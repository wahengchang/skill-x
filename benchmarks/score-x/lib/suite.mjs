// 讀取 benchmarks/<suite>/ 並核對指定題版與定稿。
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import path from 'node:path'
import * as YAML from './vendor/yaml/index.js'

const STATUS = ['draft', 'confirmed']
const PER_CASE = 3

export class UserError extends Error {
  constructor(message, code = 400) { super(message); this.code = code }
}
const sha = value => createHash('sha256').update(value).digest('hex')

function parseAnswer(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text)
  if (!match) throw new UserError('missing the opening --- metadata block')
  const meta = YAML.parse(match[1])
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new UserError('invalid metadata block')
  return { meta, body: match[2] }
}

function problems(meta, body) {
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
function within(root, suite, relative) {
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

export const eligible = answer => answer.meta.status === 'confirmed' && !answer.stale && !answer.problems.length
const lf = text => text.replace(/\r\n?/g, '\n')
const approval = (suite, item, n, meta, body) => sha(JSON.stringify([
  suite, item.id, n, item.basis, item.rules, lf(body), meta.score, meta.ai_score ?? null, lf(meta.reason ?? ''),
]))

export class Suite {
  constructor(root, name) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new UserError('suite 名稱不正確')
    this.root = fs.realpathSync(root)
    this.name = name
    this.inside('cases/dev.yaml')
  }

  inside(relative) { return within(this.root, this.name, relative) }

  read(relative) {
    const fd = fs.openSync(this.inside(relative), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
    try { return fs.readFileSync(fd, 'utf8') } finally { fs.closeSync(fd) }
  }

  optional(relative) {
    try { return this.read(relative) } catch (error) { if (error.code === 404) return null; throw error }
  }

  rules() {
    const files = ['README.md', 'rubric.md'].map(name => this.optional(name))
    return files.every(text => text === null) ? null : sha(JSON.stringify(files.map(text => text === null ? null : lf(text))))
  }

  // 只有 dev.yaml 列出的題目可見。
  cases(text = this.read('cases/dev.yaml'), { allowBlank = false } = {}) {
    if (this.name.endsWith('-review')) {
      const record = this.optional('source.json')
      if (record !== null) {
        let data
        try { data = JSON.parse(record) } catch { throw new UserError('source.json：匯入紀錄格式錯誤') }
        if (data?.pending) throw new UserError('source.json：匯入尚未完成，請重新開啟原題組續作')
      }
    }
    let list
    try { list = YAML.parse(text) } catch (error) { throw new UserError('cases/dev.yaml：' + error.message) }
    const rules = this.rules()
    if (!Array.isArray(list)) throw new UserError('dev.yaml 不是題目清單')
    if (list.some(item => !item?.vars)) throw new UserError('cases/dev.yaml 缺少 vars.id 或 vars.question')
    // group 可省略。要用就每題都寫，網頁才能依分組切換。
    const grouped = list.filter(item => item?.group !== undefined).length
    if (grouped && (grouped !== list.length || !list.every(({ group }) => typeof group === 'string' && /^[a-z0-9-]{1,20}$/.test(group)))) throw new UserError('dev.yaml 的 group 須每題都有，且只用小寫英文、數字或連字號')
    const seen = new Set()
    return list.map(({ description, group, vars }) => {
      const id = vars?.id
      if (typeof id !== 'string' || !/^[A-Z][0-9]+$/.test(id)) throw new UserError('dev.yaml 有不正確的題號')
      if (seen.has(id)) throw new UserError(`dev.yaml 的題號重複：${id}`)
      seen.add(id)
      for (const field of ['question', 'source']) {
        if (Object.hasOwn(vars, field) && typeof vars[field] !== 'string') throw new UserError(`cases/dev.yaml ${id} vars.${field} 須為文字`)
      }
      const { question = '', source = '' } = vars
      if (!allowBlank && !question.trim()) throw new UserError(`cases/dev.yaml ${id} vars.question 題目空白`, 422)
      return {
        id, rules, description: String(description ?? ''), group, question, source,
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
      const errors = problems(meta, body)
      const stale = meta.status === 'confirmed' && (meta.basis !== item.basis || !!errors.length ||
        meta.approval_hash !== approval(this.name, item, n, meta, body))
      return { ...base, meta, body, problems: errors, stale }
    } catch (error) {
      return { ...base, meta: {}, body: text, problems: [error.message], stale: false }
    }
  }

  answers(item) { return this.numbers(item.id).map(n => this.answer(item, n)) }

  // 只有明確選擇評測模式才需要判準檔。一般編輯仍可處理未定稿題組。
  ready({ scale = [1, 2, 3, 4], minReferences = 1, caseId } = {}) {
    if (!Array.isArray(scale) || !scale.length || !scale.every(Number.isFinite) || new Set(scale).size !== scale.length ||
        !Number.isSafeInteger(minReferences) || minReferences < 0) throw new UserError('評測：scale 或 minReferences 無效')
    const rubric = this.optional('rubric.md')
    if (!rubric?.trim()) throw new UserError('評測：缺少非空白的 rubric.md')
    const items = caseId === undefined ? this.cases() : [this.case(caseId)]
    if (!items.length) throw new UserError('評測：cases/dev.yaml 沒有題目')
    return items.map(item => {
      const { id, basis, rules } = item
      const references = []
      for (const a of this.answers(item)) {
        if (a.problems.length || a.stale) throw new UserError(`評測 answers/${id}/${a.n}.md：` +
          (a.problems.join('；') || 'basis 或 approval_hash 已失效，需複查'))
        if (eligible(a)) references.push({ n: a.n, approval: a.meta.approval_hash })
      }
      if (references.length < minReferences) throw new UserError(`評測 answers/${id}：有效定稿 ${references.length}，至少需要 ${minReferences} 份`)
      const version = sha(JSON.stringify([this.name, id, basis, rules, scale, minReferences, references]))
      return { suite: this.name, id, basis, rules, scale: [...scale], references, version }
    })
  }

  check() {
    const report = { errors: [], notes: [], total: 0, confirmed: 0 }
    for (const item of this.cases(undefined, { allowBlank: true })) {
      const list = this.answers(item)
      if (!item.question.trim()) report.errors.push(`${item.id}：題目空白`)
      if (list.length !== PER_CASE) report.notes.push(`${item.id}：有 ${list.length} 份答案，預期 ${PER_CASE} 份`)
      for (const answer of list) {
        const label = `answers/${item.id}/${answer.n}.md`
        report.total++
        for (const problem of answer.problems) report.errors.push(`${label}：${problem}`)
        const missing = ['score','ai_score','reason'].filter(key => !Object.hasOwn(answer.meta, key))
        if (missing.length) report.notes.push(`${label}：舊檔缺欄 ${missing.join('、')}`)
        if (answer.meta.ai_score != null && ![1,2,3,4].includes(answer.meta.ai_score)) report.notes.push(`${label}：ai_score 不在 1–4，請核對原始建議`)
        if (eligible(answer)) report.confirmed++
        else if (answer.meta.status !== 'confirmed') report.notes.push(`${label}：${answer.meta.score == null ? '還沒評分' : '尚未定稿'}`)
        if (answer.stale) report.notes.push(`${label}：缺少或失效的 basis / approval_hash，需複查`)
      }
    }
    return report
  }
}
