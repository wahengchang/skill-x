// 編輯狀態：未保存的修改、保存順序、衝突與暫存。不碰畫面，因此可以直接測試。
export const fields = ({ body, meta }) => ({ body, score: meta.score, reason: meta.reason ?? '' })
const equal = (a, b) => ['body', 'score', 'reason'].every(name => (a[name] ?? null) === (b[name] ?? null))
// 服務保存時會統一換行、補上結尾換行並去掉理由前後的空白。
const written = value => ({ ...value, body: value.body.replace(/\r\n?/g, '\n').replace(/\n*$/, '\n'), reason: value.reason.trim() })
const summary = ({ n, meta, stale, problems }) => ({ n, status: meta.status, stale, wrong: problems.length > 0 })

// 瀏覽器可能禁用或寫滿儲存空間。讀不到就當作沒有，寫不進就回傳 false。
export const safeStorage = open => ({
  get(key) { try { return open().getItem(key) } catch { return null } },
  set(key, value) { try { open().setItem(key, value); return true } catch { return false } },
  remove(key) { try { open().removeItem(key) } catch { /* 留著舊暫存不影響正確性 */ } },
  keys() { try { return Object.keys(open()) } catch { return [] } },
})

export class Store {
  suite = null
  current = null
  edits = new Map() // 「題號/編號」→ { value, base, slot, text, stored, line }；line 辨識同一段連續的編輯
  saving = new Map()
  notes = new Map() // 沒有保存的原因
  conflicts = new Map() // 檔案目前的版本
  renewed = new Set() // 定稿時發現題目已更新
  #unsure = new Set() // 保存沒有收到回應，不確定檔案是否已改
  #turn = 0
  #epoch = 0

  constructor({ call, storage }) { this.call = call; this.storage = storage }

  name(n, id = this.current.id) { return `${id}/${n}` }
  saved(n) { return this.current.answers.find(answer => answer.n === n) }
  values(n) { return this.edits.get(this.name(n))?.value ?? fields(this.saved(n)) }
  get turn() { return this.#turn }

  // 恢復暫存的分頁會接手同一個位置，可能改寫或清掉它。還留著內容的分頁要重新存一份。
  allStored() {
    for (const [name, edit] of this.edits) if (!edit.stored || this.storage.get(edit.slot) !== edit.text) this.#keep(name, edit.value, edit.base, edit.line, edit.at)
    return [...this.edits.values()].every(edit => edit.stored)
  }

  // 每份草稿有自己的暫存位置。內容若已不是自己上次寫的，代表另一個分頁在用，就改用新位置，不覆蓋它。
  #keep(name, value, base, line, at = Date.now()) {
    const old = this.edits.get(name)
    const mine = old && this.storage.get(old.slot) === old.text
    const slot = mine ? old.slot : `edit/${this.suite.suite}/${name}/${Math.random().toString(36).slice(2)}`
    const text = JSON.stringify({ value, base, at })
    const stored = this.storage.set(slot, text)
    this.edits.set(name, { value, base, line, at, slot, stored, text: stored ? text : mine ? old.text : null })
  }

  #drop(name) {
    const edit = this.edits.get(name)
    if (edit?.text && this.storage.get(edit.slot) === edit.text) this.storage.remove(edit.slot)
    this.edits.delete(name)
  }

  discard(name) {
    this.#drop(name)
    if (this.saving.has(name)) this.saving.get(name).line = null // 之後的編輯與這次保存無關
    for (const store of [this.conflicts, this.notes, this.renewed]) store.delete(name)
  }
  discardAll() { for (const name of new Set([...this.edits.keys(), ...this.conflicts.keys(), ...this.notes.keys(), ...this.saving.keys()])) this.discard(name) }

  // 同一份答案有多份暫存時取最新的，其餘留著，下次開啟再恢復。
  restore() {
    let extra = 0
    for (const item of this.suite.cases) for (const { n } of item.answers) {
      const name = this.name(n, item.id), prefix = `edit/${this.suite.suite}/${name}`
      const found = this.storage.keys().filter(key => key === prefix || key.startsWith(prefix + '/')).flatMap(slot => {
        const text = this.storage.get(slot)
        try {
          const { value, base, at = 0 } = JSON.parse(text)
          return typeof value.body === 'string' && typeof value.reason === 'string' && typeof base === 'string' ? [{ value: { body: value.body, score: value.score, reason: value.reason }, base, at, slot, text, stored: true, line: {} }] : []
        } catch { return [] }
      }).sort((a, b) => b.at - a.at)
      if (!found.length) continue
      this.edits.set(name, found[0])
      extra += found.length - 1
    }
    return { found: this.edits.size, extra }
  }

  change(n, patch) {
    const name = this.name(n), value = { ...this.values(n), ...patch }
    const edit = this.edits.get(name), job = this.saving.get(name)
    // 保存途中或結果不明時，改回原樣也算新的修改，因為檔案可能已是剛送出的版本。
    if (!job && !this.#unsure.has(name) && equal(value, fields(this.saved(n)))) this.#drop(name)
    else this.#keep(name, value, edit?.base ?? this.saved(n).hash, edit?.line ?? job?.line ?? {})
  }

  #apply(id, answer) {
    if (this.current?.id === id) this.current.answers = this.current.answers.map(old => old.n === answer.n ? answer : old)
    const item = this.suite.cases.find(item => item.id === id)
    if (item) item.answers = item.answers.map(old => old.n === answer.n ? summary(answer) : old)
  }

  // 只採用最後一次選的題目；讀取期間若有保存完成，舊快照作廢並重讀。
  async load(id) {
    const turn = ++this.#turn
    let item, epoch
    do {
      epoch = this.#epoch
      try { item = await this.call('GET', '/api/case?id=' + encodeURIComponent(id)) } catch (error) {
        if (turn !== this.#turn) return false
        throw error
      }
      if (turn !== this.#turn) return false
    } while (epoch !== this.#epoch)
    this.current = item
    const entry = this.suite.cases.find(other => other.id === id)
    if (entry) entry.answers = item.answers.map(summary)
    for (const answer of item.answers) {
      const name = this.name(answer.n)
      if (!this.saving.has(name)) this.#unsure.delete(name)
      if (!answer.broken && !this.saving.has(name) && this.edits.has(name) && equal(this.edits.get(name).value, fields(answer))) this.#drop(name)
      if (this.conflicts.has(name)) { if (this.edits.has(name)) this.conflicts.set(name, answer); else this.conflicts.delete(name) }
    }
    return true
  }

  // 同一份答案一次只送一個保存。回傳 saved、failed、basis（題目已更新）或 busy。
  async save(n, status) {
    const { id, basis } = this.current, name = this.name(n)
    if (this.saving.has(name)) return 'busy'
    const edit = this.edits.get(name), input = edit?.value ?? this.values(n), job = { line: edit?.line ?? {} }
    this.saving.set(name, job)
    const mine = () => { const latest = this.edits.get(name); return latest && latest.line === job.line ? latest : null }
    const done = answer => {
      this.#epoch++
      this.#unsure.delete(name)
      for (const store of [this.notes, this.conflicts, this.renewed]) store.delete(name)
      this.#apply(id, answer)
      const latest = this.edits.get(name)
      if (latest && equal(latest.value, fields(answer)) || mine()?.value === input) this.#drop(name)
      else if (mine()) this.#keep(name, latest.value, answer.hash, job.line) // 保存途中又改了
      return 'saved'
    }
    try {
      return done(await this.call('PUT', '/api/answer', { id, n, hash: edit?.base ?? this.saved(n).hash, status, basis, rules: this.current.rules, ...input }))
    } catch (error) {
      const now = error.data?.current
      // 上次其實已寫入、只是沒收到回應時，檔案會與這次要存的相同。
      if (now && !now.broken && now.meta.status === status && (status !== 'confirmed' || (!now.stale && now.meta.basis === basis)) && equal(written(input), written(fields(now)))) return done(now)
      if (now) this.conflicts.set(name, now)
      else this.notes.set(name, error.message)
      if (!(error.status < 500)) { this.#unsure.add(name); this.#epoch++ } // 先前的讀取也不可信
      if (error.data?.basis) { this.renewed.add(name); return 'basis' }
      return 'failed'
    } finally { this.saving.delete(name) }
  }

  state(id, answer) {
    if (this.edits.has(this.name(answer.n, id))) return 'dirty'
    return answer.wrong ? 'wrong' : answer.stale ? 'stale' : answer.status === 'confirmed' ? 'done' : ''
  }
  complete(item) { return item.answers.length > 0 && item.answers.every(answer => this.state(item.id, answer) === 'done') }
}
