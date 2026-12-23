// 讀寫 benchmarks/<suite>/。所有路徑都由題號與編號組成，不接受外部傳入的路徑。
import { createHash, randomBytes } from 'node:crypto'
import * as fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import * as YAML from '../vendor/yaml/index.js'

export const STATUS = ['draft', 'confirmed']
export const PER_CASE = 3

export class UserError extends Error {
  constructor(message, code = 400, data) { super(message); this.code = code; this.data = data }
}
const sha = value => createHash('sha256').update(value).digest('hex')

export function parseAnswer(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text)
  if (!match) throw new UserError('missing the opening --- metadata block')
  const meta = YAML.parse(match[1])
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new UserError('invalid metadata block')
  return { meta, body: match[2] }
}

// 網頁無法代為修正的欄位錯誤，要請使用者直接改檔案。
const unfixable = meta => meta.reason != null && typeof meta.reason !== 'string'

// 在原文上只替換一個欄位的值。其他文字（註解、錨點、長數字、換行格式）一個字都不動。
function setField(head, key, value, eol, block) {
  const pair = YAML.parseDocument(head).contents.items.find(item => item.key?.value === key)
  // 區塊寫法（| 或 >）的註解在第一行，改成單行寫法並把註解接在後面。
  const note = pair?.value ? /^[|>][^\s#]*([ \t]+#[^\r\n]*)/.exec(head.slice(pair.value.range[0]))?.[1] ?? '' : ''
  const line = YAML.stringify({ [key]: value }, { lineWidth: 0, ...((!block || note) && { blockQuote: false }) }).replace(/\n$/, '').replaceAll('\n', eol)
  if (!pair) return value === undefined ? head : head + eol + line
  if (value === undefined) {
    const start = head.lastIndexOf('\n', pair.key.range[0]) + 1, last = pair.value.range[1], end = head.indexOf('\n', head[last - 1] === '\n' ? last - 1 : last)
    return end < 0 ? head.slice(0, start).replace(/\r?\n$/, '') : head.slice(0, start) + head.slice(end + 1)
  }
  const [start, end] = pair.value.range
  const gap = /\s/.test(head[start - 1]) ? '' : ' ', tail = /(\r?\n)*$/.exec(head.slice(start, end))[0]
  return head.slice(0, start) + gap + line.slice(key.length + 2) + note + tail + (head[end] === '#' ? ' ' : '') + head.slice(end)
}

export function updateAnswer(text, patch, body) {
  const [, head, old] = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text)
  const lf = value => value.replace(/\r\n?/g, '\n')
  const eol = /^---\r\n/.test(text) ? '\r\n' : '\n'
  const before = YAML.parse(head)
  const nextBody = lf(body) === lf(old) ? old : lf(body).replace(/\n*$/, '\n').replaceAll('\n', eol)
  // 寫入前重新解析：指定的欄位要正確，其他欄位不能受影響。否則寧可不寫。
  const want = { ...before, ...patch }
  const right = candidate => {
    try {
      const { meta, body } = parseAnswer(candidate)
      return body === nextBody && [...new Set([...Object.keys(want), ...Object.keys(meta)])].every(key => isDeepStrictEqual(meta[key], want[key]))
    } catch { return false }
  }
  for (const block of [true, false]) {
    let next = head
    for (const [key, value] of Object.entries(patch)) if (before[key] !== value) next = setField(next, key, value, eol, block)
    const candidate = `---${eol}${next}${eol}---${eol}${nextBody}`
    if (right(candidate)) return candidate
  }
  throw new UserError('This file uses YAML that cannot be edited safely here. Edit the file directly', 422)
}

export const newAnswer = ({ body, score, reason }) => {
  const meta = { status: 'draft', score, ai_score: score, reason: String(reason).trim() }, text = String(body).replace(/\r\n?/g, '\n').replace(/\n*$/, '\n')
  const wrong = problems({ ...meta, status: 'confirmed', basis: '-' }, text)
  if (wrong.length) throw new UserError('AI returned an unusable answer: ' + wrong.join('; '))
  return `---\n${YAML.stringify(meta, { lineWidth: 0 })}---\n${text}`
}

// 換掉指定題目的 question 和 source。相同的長背景只存一份，其他題用別名引用。
export function replaceInputs(text, changes) {
  const document = YAML.parseDocument(text), before = YAML.parse(text), items = document.contents.items
  const want = before.map(item => {
    const vars = { ...item.vars, ...changes.get(item.vars.id) }
    if (vars.source === '') delete vars.source
    return { ...item, vars }
  })
  // 沿用原本的別名，差異才只有真正改過的地方。
  const names = items.map(item => { const node = item.getIn(['vars', 'source'], true); return node?.anchor ?? (YAML.isAlias(node) ? node.source : undefined) })
  const first = new Map(), sources = want.map(({ vars }) => vars.source)
  const scalar = value => { const node = new YAML.Scalar(value); if (value.includes('\n')) node.type = 'BLOCK_LITERAL'; return node }
  items.forEach((item, i) => {
    const vars = item.get('vars', true), { question } = changes.get(want[i].vars.id) ?? {}, source = sources[i]
    if (question !== undefined && question !== before[i].vars.question) vars.set('question', scalar(question))
    if (source === undefined) return vars.delete('source')
    if (typeof source !== 'string') return
    if (first.has(source)) return vars.set('source', new YAML.Alias(first.get(source)))
    const node = scalar(source)
    if (sources.lastIndexOf(source) > i) { node.anchor = names[i] && ![...first.values()].includes(names[i]) ? names[i] : `source${first.size + 1}`; first.set(source, node.anchor) }
    vars.set('source', node)
  })
  let next
  try { next = document.toString({ lineWidth: 0 }) } catch { /* 下面一起處理 */ }
  if (!next || !isDeepStrictEqual(YAML.parse(next), want)) throw new UserError('dev.yaml uses YAML that cannot be edited safely here. Edit the file directly', 422)
  return next
}

export function problems(meta, body) {
  const out = []
  const score = value => Number.isInteger(value) && value >= 1 && value <= 4
  if (!STATUS.includes(meta.status)) out.push('status must be draft or confirmed')
  // 草稿可以還沒評分，定稿才要求分數和理由都有。
  const final = meta.status === 'confirmed'
  if (meta.score == null ? final : !score(meta.score)) out.push(meta.score == null ? 'not scored' : 'score must be a whole number from 1 to 4')
  if (meta.reason != null && typeof meta.reason !== 'string') out.push('reason must be text; add quotes in the file')
  else if (final && !meta.reason?.trim()) out.push('reason is empty')
  if (!body.trim()) out.push('answer is empty')
  if (meta.status === 'confirmed' && !meta.basis) out.push('approved answer has no basis')
  return out
}

// 逐層拒絕符號連結，避免讀寫到題組以外。
export function within(root, suite, relative) {
  let current = root
  for (const part of ['benchmarks', suite, ...relative.split('/')]) {
    if (part === '..') throw new UserError('路徑不正確', 403)
    current = path.join(current, part)
    const stat = fs.lstatSync(current, { throwIfNoEntry: false })
    if (!stat) throw new UserError('找不到 ' + relative, 404)
    if (stat.isSymbolicLink()) throw new UserError('拒絕符號連結：' + relative, 403)
  }
  return current
}

export class Suite {
  constructor(root, name) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new UserError('suite 名稱不正確')
    this.root = fs.realpathSync(root)
    this.name = name
    this.dir = path.join(this.root, 'benchmarks', name)
    this.inside('cases/dev.yaml')
  }

  inside(relative) { return within(this.root, this.name, relative) }

  read(relative) {
    const fd = fs.openSync(this.inside(relative), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
    try { return fs.readFileSync(fd, 'utf8') } finally { fs.closeSync(fd) }
  }

  // 只有 dev.yaml 列出的題目可見。
  cases() {
    const list = YAML.parse(this.read('cases/dev.yaml'))
    if (!Array.isArray(list)) throw new UserError('dev.yaml 不是題目清單')
    // group 可省略。要用就每題都寫，網頁才能依分組切換。
    const grouped = list.filter(item => item?.group !== undefined).length
    if (grouped && (grouped !== list.length || !list.every(({ group }) => typeof group === 'string' && /^[a-z0-9-]{1,20}$/.test(group)))) throw new UserError('dev.yaml 的 group 須每題都有，且只用小寫英文、數字或連字號')
    const seen = new Set()
    return list.map(({ description, group, vars }) => {
      const id = vars?.id
      if (!/^[A-Z][0-9]+$/.test(id)) throw new UserError('dev.yaml 有不正確的題號')
      if (seen.has(id)) throw new UserError(`dev.yaml 的題號重複：${id}`)
      seen.add(id)
      const question = String(vars.question ?? ''), source = String(vars.source ?? '')
      return {
        id, description: String(description ?? ''), group, question, source,
        basis: sha(JSON.stringify([question, source])).slice(0, 12),
      }
    })
  }

  case(id) {
    const found = this.cases().find(item => item.id === id)
    if (!found) throw new UserError('沒有這一題', 404)
    return found
  }

  numbers(id) {
    let dir
    try { dir = this.inside('answers/' + id) } catch (error) { if (error.code === 404) return []; throw error }
    return fs.readdirSync(dir).map(name => /^([1-9][0-9]?)\.md$/.exec(name)?.[1]).filter(Boolean)
      .map(Number).sort((a, b) => a - b)
  }

  answer(item, n, text = this.read(`answers/${item.id}/${n}.md`)) {
    const base = { n, hash: sha(text) }
    try {
      const { meta, body } = parseAnswer(text)
      return { ...base, meta, body, problems: problems(meta, body), stale: meta.status === 'confirmed' && meta.basis !== item.basis, ...(unfixable(meta) && { broken: true }) }
    } catch (error) {
      return { ...base, meta: {}, body: text, problems: [error.message], stale: false, broken: true }
    }
  }

  answers(item) { return this.numbers(item.id).map(n => this.answer(item, n)) }

  save(id, n, input) {
    const item = this.case(id)
    if (!this.numbers(id).includes(n)) throw new UserError('Answer not found', 404)
    const text = this.read(`answers/${id}/${n}.md`)
    const now = this.answer(item, n, text)
    if (now.broken) throw new UserError('The file is invalid. Fix the file directly first', 409)
    if (now.hash !== input.hash) throw new UserError('The file changed while you were editing. Not saved', 409, { current: now })

    if (input.status === 'confirmed' && input.basis !== item.basis) throw new UserError('題目或背景剛更新過。請看過上方的新內容，再定稿一次。', 409, { basis: true })
    if (typeof input.reason !== 'string' || typeof input.body !== 'string') throw new UserError('Reason and answer must be text', 422)

    const { body } = input
    // 理由沒動過就保留原文，包括前後空白。
    const reason = input.reason === (now.meta.reason ?? '') ? now.meta.reason : input.reason.trim()
    const patch = { status: input.status, score: input.score, reason, basis: input.status === 'confirmed' ? item.basis : undefined }
    const wrong = problems({ ...now.meta, ...patch }, body)
    if (wrong.length) throw new UserError(wrong.join('；'), 422)

    const next = updateAnswer(text, patch, body)
    this.write(`answers/${id}/${n}.md`, next, () => {
      if (this.answer(item, n).hash !== input.hash) throw new UserError('The file changed while you were editing. Not saved', 409, { current: this.answer(item, n) })
    })
    return this.answer(item, n)
  }

  // 先寫暫存檔再換名，避免留下寫到一半的檔案。
  write(relative, text, guard = () => {}) {
    const parent = path.dirname(relative)
    if (/^answers\/[A-Z][0-9]+$/.test(parent)) {
      for (const each of ['answers', parent]) {
        const target = path.join(this.dir, each)
        if (!fs.lstatSync(target, { throwIfNoEntry: false })) fs.mkdirSync(target)
        this.inside(each)
      }
    }
    const dir = this.inside(parent), name = path.basename(relative)
    const temp = path.join(dir, `.tmp-${randomBytes(6).toString('hex')}`)
    try {
      const fd = fs.openSync(temp, 'wx', 0o644)
      try { fs.writeFileSync(fd, text); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
      guard()
      fs.renameSync(temp, path.join(dir, name))
    } catch (error) {
      fs.rmSync(temp, { force: true })
      throw error
    }
  }

  check() {
    const report = { errors: [], notes: [], total: 0, confirmed: 0 }
    for (const item of this.cases()) {
      const list = this.answers(item)
      if (!item.question.trim()) report.errors.push(`${item.id}：題目空白`)
      if (list.length !== PER_CASE) report.notes.push(`${item.id}：有 ${list.length} 份答案，預期 ${PER_CASE} 份`)
      for (const answer of list) {
        const label = `${item.id}/${answer.n}.md`
        report.total++
        for (const problem of answer.problems) report.errors.push(`${label}：${problem}`)
        if (answer.meta.status === 'confirmed') report.confirmed++
        else report.notes.push(`${label}：${answer.meta.score == null ? '還沒評分' : '尚未定稿'}`)
        if (answer.stale) report.notes.push(`${label}：定稿後題目或背景有變，需複查`)
      }
    }
    return report
  }
}
