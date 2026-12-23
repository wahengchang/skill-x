// 兩份答案的盲選。讀 <批次>/batch.json，票另存 <批次>/votes/<批次 ID>.json，不碰答案檔。
import { createHash, randomBytes, randomInt } from 'node:crypto'
import * as fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHOICES, sameFeedback, TAGS, TARGETS, tidyFeedback } from '../ui/pair-terms.js'
import { createApp, listen, revisionOf, SHARED } from './http.mjs'
import { UserError } from './suite.mjs'

const STATIC = {
  '/': ['ui/pairs.html', 'text/html'],
  '/pairs.js': ['ui/pairs.js', 'text/javascript'],
  '/pairs.css': ['ui/pairs.css', 'text/css'],
  '/pair-terms.js': ['ui/pair-terms.js', 'text/javascript'],
  ...SHARED,
}
const revisionId = revisionOf(['scripts/pairs.mjs', 'scripts/suite.mjs'], STATIC)
const SIDES = ['A', 'B'], FORMAT = 1, ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const sha = value => createHash('sha256').update(value).digest('hex')
const text = value => typeof value === 'string' && value.trim() !== ''
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const parse = (file, name) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) { throw new UserError(`${name} 讀不出來：${error.code ?? 'JSON 格式錯誤'}`) } }

// 錯誤訊息會提到版本，只給終端機看；網頁收到的是不含細節的說法。
export function readBatch(dir) {
  const fail = message => { throw new UserError('batch.json：' + message) }
  const real = fs.realpathSync(dir), batch = parse(path.join(real, 'batch.json'), 'batch.json')
  if (!plain(batch)) fail('最外層要是物件')
  const { format, id, title = '', versions, pairs } = batch
  if (format !== FORMAT) fail(`format 要是 ${FORMAT}`)
  if (typeof id !== 'string' || !ID.test(id)) fail('id 只能用英文、數字、- 和 _')
  if (typeof title !== 'string') fail('title 要是文字')
  if (!plain(versions) || Object.keys(versions).length < 2 || !Object.values(versions).every(text)) fail('versions 至少兩個版本，各有名稱')
  if (!Array.isArray(pairs) || !pairs.length) fail('pairs 是空的')
  const seen = new Set()
  const list = pairs.map((pair, i) => {
    const where = `第 ${i + 1} 題`
    if (!plain(pair) || typeof pair.id !== 'string' || !ID.test(pair.id)) fail(`${where}的 id 只能用英文、數字、- 和 _`)
    if (seen.has(pair.id)) fail(`題號 ${pair.id} 重複`)
    seen.add(pair.id)
    if (!text(pair.question)) fail(`${pair.id} 沒有 question`)
    for (const key of ['title', 'mode', 'source']) if (pair[key] !== undefined && typeof pair[key] !== 'string') fail(`${pair.id} 的 ${key} 要是文字`)
    const names = plain(pair.answers) ? Object.keys(pair.answers) : []
    if (names.length !== 2 || !names.every(name => Object.hasOwn(versions, name))) fail(`${pair.id} 的 answers 要剛好兩個 versions 內的版本`)
    const answers = Object.fromEntries(names.sort().map(version => {
      const { file, model } = pair.answers[version] ?? {}
      if (!text(file) || !text(model)) fail(`${pair.id} 的 ${version} 要有 file 和 model`)
      let full, body
      try { full = fs.realpathSync(path.resolve(real, file)) } catch { fail(`找不到 ${file}`) }
      if (!full.startsWith(real + path.sep)) fail(`${file} 不在批次目錄內`)
      const bytes = fs.readFileSync(full)
      try { body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) } catch { fail(`${file} 不是 UTF-8 文字`) }
      if (!body.trim()) fail(`${file} 是空的`)
      return [version, { model, hash: sha(bytes), body }]
    }))
    return { id: pair.id, title: pair.title ?? '', mode: pair.mode ?? '', question: pair.question, source: pair.source ?? '', answers }
  })
  // 會影響判斷的內容都算在內：批次、題目、背景、兩份原答、版本和模型。
  const names = Object.keys(versions).sort().map(key => [key, versions[key]])
  const basis = sha(JSON.stringify([id, names, list.map(({ id, question, source, answers }) => [id, question, source, Object.entries(answers).map(([version, { model, hash }]) => [version, model, hash])])]))
  return { dir: real, id, title, versions, pairs: list, basis }
}

// 只給終端機使用。舊版三選項紀錄沒有 format，轉成同樣的形狀，原檔不動。
export function readRecord(file) {
  const old = parse(file, path.basename(file))
  if (!plain(old) || !plain(old.votes)) throw new UserError('這不是盲選紀錄')
  if (old.format === FORMAT) return old
  if (old.format !== undefined || !Object.values(old.votes).every(choice => ['A', 'B', 'tie'].includes(choice))) throw new UserError('不支援這個紀錄格式')
  const history = (old.history ?? []).map(({ id, choice, at }) => ({ id, choice, feedback: {}, at }))
  const votes = Object.fromEntries(Object.entries(old.votes).map(([id, choice]) => {
    const own = history.filter(entry => entry.id === id)
    return [id, { choice, feedback: {}, at: own.at(-1)?.at ?? null, rev: own.length || 1 }]
  }))
  // 舊檔揭曉後只留下版本名稱，沒有版本代號，因此名稱同時當代號。
  const items = Object.fromEntries((old.result?.rows ?? []).map(row => [row.id, Object.fromEntries(SIDES.map(side => {
    const name = row[side.toLowerCase()]
    return [side, { version: name, name, model: row.model ?? null }]
  }))]))
  return { format: 0, legacy: true, batch: null, basis: old.basis ?? null, rev: old.rev ?? 0, revealed: old.result ? history.at(-1)?.at ?? null : null, items, votes, history }
}

export class Round {
  constructor(dir) {
    this.dir = dir
    this.batch = readBatch(dir)
    this.file = path.join(this.batch.dir, 'votes', this.batch.id + '.json')
  }
  get begun() { return fs.existsSync(this.file) }
  // 檢查內容與紀錄是否仍是同一輪。started 為 true 時，紀錄不見也算錯，不會悄悄重抽順序。
  load() {
    const batch = readBatch(this.dir), record = readRecord(this.file)
    if (record.legacy || record.batch !== batch.id) throw new UserError('votes/ 內的紀錄不屬於這一批')
    if (record.basis !== batch.basis) throw new UserError(`這批資料在開始投票後改過，舊票不能沿用。舊紀錄原封不動留在 votes/${batch.id}.json。要重新投票，請在 batch.json 換一個新的 id。`, 409)
    if (this.round && record.round !== this.round) throw new UserError('紀錄已換成另一輪，請重新開啟', 409)
    return { batch, record }
  }
  // 第一次開啟時抽 A/B 並記下整輪的版本。之後只讀，不重抽。
  start() {
    if (!this.begun) {
      const { id, basis, versions, pairs } = this.batch
      const items = Object.fromEntries(pairs.map(pair => {
        const names = Object.keys(pair.answers)
        if (randomInt(2)) names.reverse()
        return [pair.id, Object.fromEntries(SIDES.map((side, i) => {
          const { model, hash } = pair.answers[names[i]]
          return [side, { version: names[i], name: versions[names[i]], model, hash }]
        }))]
      }))
      const record = { format: FORMAT, batch: id, basis, round: randomBytes(8).toString('hex'), created: new Date().toISOString(), rev: 0, revealed: null, items, votes: {}, history: [] }
      fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 })
      const draft = this.#draft(record)
      // link 不會蓋掉既有檔案：同時開啟兩次，只有先完成的那次算數。
      try { fs.linkSync(draft, this.file) } catch (error) { if (error.code !== 'EEXIST') throw error } finally { fs.rmSync(draft, { force: true }) }
    }
    this.round = this.load().record.round
    return this
  }
  #draft(record) {
    const draft = `${this.file}.${randomBytes(6).toString('hex')}.tmp`, handle = fs.openSync(draft, 'wx', 0o600)
    try { fs.writeFileSync(handle, JSON.stringify(record, null, 2) + '\n'); fs.fsyncSync(handle) } finally { fs.closeSync(handle) }
    return draft
  }
  // 讀取、比對、寫入在同一個鎖內完成，就算有兩個服務也不會互相蓋掉。
  #locked(work) {
    const lock = this.file + '.lock'
    const age = Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now())
    if (age > 10_000) fs.rmSync(lock, { force: true })
    try { fs.closeSync(fs.openSync(lock, 'wx', 0o600)) } catch (error) { throw error.code === 'EEXIST' ? new UserError('紀錄正在寫入，請再按一次', 503) : error }
    try { return work() } finally { fs.rmSync(lock, { force: true }) }
  }

  // 送到網頁的投票狀態。揭曉前不含版本、模型或檔案位置。
  #view({ batch, record }) {
    const votes = Object.fromEntries(Object.entries(record.votes).map(([id, { choice, feedback, rev }]) => [id, { choice, feedback, rev }]))
    if (!record.revealed) return { votes, result: null }
    const totals = Object.fromEntries(Object.entries(batch.versions).map(([key, name]) => [key, { name, votes: 0 }]))
    let tie = 0, neither = 0
    for (const [id, { choice }] of Object.entries(record.votes)) {
      if (choice === 'tie') tie++
      else if (choice === 'neither') neither++
      else totals[record.items[id][choice].version].votes++
    }
    const sides = Object.fromEntries(Object.entries(record.items).map(([id, item]) => [id, Object.fromEntries(SIDES.map(side => [side, { name: item[side].name, model: item[side].model }]))]))
    return { votes, result: { totals: Object.values(totals), tie, neither, sides } }
  }
  state() {
    const now = this.load()
    return { round: this.round, title: now.batch.title, cases: now.batch.pairs.map(({ id, title, mode, question }) => ({ id, title, mode, question })), ...this.#view(now) }
  }
  pair(id) {
    const { batch, record } = this.load(), pair = batch.pairs.find(pair => pair.id === id)
    if (!pair) throw new UserError('沒有這一題', 404)
    return { id, source: pair.source, answers: Object.fromEntries(SIDES.map(side => [side, pair.answers[record.items[id][side].version].body])) }
  }
  vote({ round, id, rev, choice, feedback } = {}) {
    if (!Object.hasOwn(CHOICES, choice ?? '')) throw new UserError('請從四個選項選一個', 422)
    this.#check(feedback)
    const clean = tidyFeedback(feedback)
    return this.#locked(() => {
      const now = this.load(), { batch, record } = now
      if (round !== this.round) throw new UserError('紀錄已換成另一輪，請重新開啟', 409)
      if (!batch.pairs.some(pair => pair.id === id)) throw new UserError('沒有這一題', 404)
      const old = record.votes[id]
      if ((old?.rev ?? 0) !== rev) {
        // 上次其實存到了，只是網頁沒收到回應：內容相同就當作成功，不重複記錄。
        if (old && old.choice === choice && sameFeedback(old.feedback, clean)) return this.#view(now)
        throw new UserError('這題在別的分頁改過，這次沒有寫入', 409, { conflict: true, ...this.#view(now) })
      }
      if (record.revealed) throw new UserError('已經揭曉，不能再改', 409, this.#view(now))
      const at = new Date().toISOString(), vote = { choice, feedback: clean, at, rev: rev + 1 }
      record.votes[id] = vote
      record.rev++
      record.history.push({ id, ...vote })
      if (batch.pairs.every(pair => record.votes[pair.id])) record.revealed = at
      const draft = this.#draft(record)
      try { fs.renameSync(draft, this.file) } finally { fs.rmSync(draft, { force: true }) }
      return this.#view(now)
    })
  }
  #check(feedback) {
    const right = feedback === undefined || plain(feedback) && Object.entries(feedback).every(([target, value]) => Object.hasOwn(TARGETS, target) && plain(value) &&
      (value.tags === undefined || Array.isArray(value.tags) && value.tags.every(tag => typeof tag === 'string' && Object.hasOwn(TAGS, tag))) &&
      (value.comment === undefined || typeof value.comment === 'string' && value.comment.length <= 5000))
    if (!right) throw new UserError('標籤或評語格式不正確', 422)
  }
}

export function createPairServer(round, { token, version = revisionId, onStop } = {}) {
  // 批次讀取錯誤可能帶有版本名稱，細節只寫到服務紀錄。
  const safe = work => {
    try { return work() } catch (error) {
      if (!(error instanceof UserError) || error.code !== 400) throw error
      console.error(error.message)
      throw new UserError('這批資料改過或讀不到，已停止收票。請重新執行開啟指令，會顯示原因。', 409)
    }
  }
  const api = async (request, url, body) => {
    const route = `${request.method} ${url.pathname}`
    if (route === 'GET /api/pairs') return safe(() => round.state())
    if (route === 'GET /api/pair') return safe(() => round.pair(url.searchParams.get('id')))
    if (route === 'PUT /api/vote') {
      const input = await body()
      if (!plain(input)) throw new UserError('格式不正確', 422)
      return safe(() => round.vote(input))
    }
    throw new UserError('Unknown action', 404)
  }
  return createApp({ files: STATIC, api, token, version, onStop })
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [target, mode, stateFile] = process.argv.slice(2)
  try {
    if (mode === '--read') {
      const record = readRecord(target)
      // 還沒揭曉就只報進度，避免旁邊的人或 AI 先看到對照。
      console.log(JSON.stringify(record.revealed || record.legacy ? record : { batch: record.batch, revealed: null, voted: Object.keys(record.votes).length, total: Object.keys(record.items).length }, null, 2))
    } else {
      // 內容改過也算新版本，open.sh 才會重新核對並換掉舊服務。
      const round = new Round(target), version = revisionId + '-' + round.batch.basis.slice(0, 16)
      if (mode === '--serve' && stateFile) {
        round.start()
        const stop = () => { try { fs.rmSync(stateFile, { force: true }) } finally { process.exit(0) } }
        const { server, token } = createPairServer(round, { version, onStop: stop })
        process.on('SIGINT', stop).on('SIGTERM', stop)
        listen(server, token, 32000 + createHash('sha256').update(round.batch.dir).digest().readUInt16BE(0) % 12000, stateFile)
      } else {
        const record = round.begun ? round.load().record : undefined
        if (mode === '--version') console.log(version)
        else if (mode === '--check') console.log(`${round.batch.pairs.length} 題，${record ? `已選 ${Object.keys(record.votes).length} 題${record.revealed ? '，已揭曉' : ''}` : '尚未開始'}`)
        else throw new UserError('請用 open.sh --pairs 開啟')
      }
    }
  } catch (error) {
    console.error(error instanceof UserError ? error.message : error)
    process.exitCode = 1
  }
}
