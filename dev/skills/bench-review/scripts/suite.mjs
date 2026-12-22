// 讀寫 benchmarks/<suite>/。所有路徑都由題號與編號組成，不接受外部傳入的路徑。
import { createHash, randomBytes } from 'node:crypto'
import { execFile } from 'node:child_process'
import * as fs from 'node:fs'
import path from 'node:path'
import * as YAML from '../vendor/yaml/index.js'

export const STATUS = ['draft', 'confirmed']
export const DEPTH = ['too_shallow', 'fit', 'too_deep']
export const PER_CASE = 3
const FIELDS = ['status', 'score', 'ai_score', 'depth', 'reason', 'origin', 'basis']

export class UserError extends Error {
  constructor(message, code = 400, data) { super(message); this.code = code; this.data = data }
}
const sha = value => createHash('sha256').update(value).digest('hex')

export function parseAnswer(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text)
  if (!match) throw new UserError('缺少開頭的 --- 欄位區')
  const meta = YAML.parse(match[1])
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new UserError('欄位區格式不正確')
  return { meta, body: match[2] }
}

export function formatAnswer(meta, body) {
  const ordered = {}
  for (const key of FIELDS) if (meta[key] !== undefined) ordered[key] = meta[key]
  for (const key of Object.keys(meta)) if (!(key in ordered) && meta[key] !== undefined) ordered[key] = meta[key]
  return `---\n${YAML.stringify(ordered, { lineWidth: 0 })}---\n${body.replace(/\r\n?/g, '\n').replace(/\n*$/, '\n')}`
}

export function problems(meta, body) {
  const out = []
  const score = value => Number.isInteger(value) && value >= 1 && value <= 4
  if (!STATUS.includes(meta.status)) out.push('status 須為 draft 或 confirmed')
  if (!score(meta.score)) out.push('score 須為 1–4 的整數')
  if (meta.ai_score !== undefined && !score(meta.ai_score)) out.push('ai_score 須為 1–4 的整數')
  if (!DEPTH.includes(meta.depth)) out.push('depth 須為 too_shallow、fit 或 too_deep')
  if (typeof meta.reason !== 'string' || !meta.reason.trim()) out.push('理由不可空白')
  if (!body.trim()) out.push('答案不可空白')
  if (meta.status === 'confirmed' && !meta.basis) out.push('定稿缺少 basis')
  return out
}

export class Suite {
  constructor(root, name) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new UserError('suite 名稱不正確')
    this.root = fs.realpathSync(root)
    this.name = name
    this.dir = path.join(this.root, 'benchmarks', name)
    this.inside('cases/dev.yaml')
  }

  // 逐層拒絕符號連結，避免讀寫到 suite 以外。
  inside(relative) {
    let current = this.root
    for (const part of ['benchmarks', this.name, ...relative.split('/')]) {
      current = path.join(current, part)
      const stat = fs.lstatSync(current, { throwIfNoEntry: false })
      if (!stat) throw new UserError('找不到 ' + relative, 404)
      if (stat.isSymbolicLink()) throw new UserError('拒絕符號連結：' + relative, 403)
    }
    return current
  }

  read(relative) {
    const fd = fs.openSync(this.inside(relative), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
    try { return fs.readFileSync(fd, 'utf8') } finally { fs.closeSync(fd) }
  }

  // 只有 dev.yaml 列出的題目可見。rubric 其他列一律不回傳，也不提及。
  cases() {
    const list = YAML.parse(this.read('cases/dev.yaml'))
    if (!Array.isArray(list)) throw new UserError('dev.yaml 不是題目清單')
    let rubric = ''
    try { rubric = this.read('rubric.md') } catch (error) { if (error.code !== 404) throw error }
    return list.map(({ description, vars }) => {
      const id = vars?.id
      if (!/^[A-Z][0-9]+$/.test(id)) throw new UserError('dev.yaml 有不正確的題號')
      const row = rubric.split('\n').find(line => line.split('|')[1]?.trim() === id) ?? ''
      const cells = row.split('|').map(cell => cell.trim())
      const { question = '', source = '' } = vars
      return {
        id, description: description ?? id, question, source,
        precheck: cells[2] ?? '', criteria: cells[3] ?? '',
        basis: sha(JSON.stringify([question, source, row])).slice(0, 12),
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

  answer(item, n) {
    const text = this.read(`answers/${item.id}/${n}.md`)
    const base = { n, hash: sha(text) }
    try {
      const { meta, body } = parseAnswer(text)
      return { ...base, meta, body, problems: problems(meta, body), stale: meta.status === 'confirmed' && meta.basis !== item.basis }
    } catch (error) {
      return { ...base, meta: {}, body: text, problems: [error.message], stale: false, broken: true }
    }
  }

  answers(item) { return this.numbers(item.id).map(n => this.answer(item, n)) }

  save(id, n, input) {
    const item = this.case(id)
    if (!this.numbers(id).includes(n)) throw new UserError('沒有這份答案', 404)
    const now = this.answer(item, n)
    if (now.broken) throw new UserError('檔案格式有誤，請先直接修正檔案', 409)
    if (now.hash !== input.hash) throw new UserError('檔案在你編輯期間被改過，沒有保存', 409, { current: now })

    const meta = { ...now.meta, status: input.status, score: input.score, depth: input.depth, reason: String(input.reason ?? '').trim() }
    delete meta.basis
    if (meta.status === 'confirmed') meta.basis = item.basis
    const body = String(input.body ?? '')
    const wrong = problems(meta, body)
    if (wrong.length) throw new UserError(wrong.join('；'), 422)

    const dir = this.inside('answers/' + id)
    const temp = path.join(dir, `.tmp-${randomBytes(6).toString('hex')}`)
    try {
      const fd = fs.openSync(temp, 'wx', 0o644)
      try { fs.writeFileSync(fd, formatAnswer(meta, body)); fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
      if (this.answer(item, n).hash !== input.hash) throw new UserError('檔案在你編輯期間被改過，沒有保存', 409, { current: this.answer(item, n) })
      fs.renameSync(temp, path.join(dir, n + '.md'))
    } catch (error) {
      fs.rmSync(temp, { force: true })
      throw error
    }
    return this.answer(item, n)
  }

  // 初篩程式屬於 repo，只能讀自己，不能寫檔或啟動其他程式。
  precheck(id, body) {
    let file
    try { file = this.inside('checks.cjs') } catch { return Promise.resolve(null) }
    const code = `const c=require(process.argv[1]);let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const r=c(s,{vars:{id:process.argv[2]}});process.stdout.write(JSON.stringify({pass:!!r.pass,reason:String(r.reason)}))})`
    return new Promise(resolve => {
      const child = execFile(process.execPath, ['--permission', '--allow-fs-read=' + file, '-e', code, file, id],
        { timeout: 5000, env: {} }, (error, stdout) => {
          try { resolve(JSON.parse(stdout)) } catch { resolve({ pass: null, reason: '初篩程式無法執行' }) }
        })
      child.stdin.on('error', () => {})
      child.stdin.end(body)
    })
  }

  check() {
    const report = { errors: [], notes: [], total: 0, confirmed: 0 }
    for (const item of this.cases()) {
      const list = this.answers(item)
      if (list.length !== PER_CASE) report.notes.push(`${item.id}：有 ${list.length} 份答案，預期 ${PER_CASE} 份`)
      for (const answer of list) {
        const label = `${item.id}/${answer.n}.md`
        report.total++
        for (const problem of answer.problems) report.errors.push(`${label}：${problem}`)
        if (answer.meta.status === 'confirmed') report.confirmed++
        else report.notes.push(`${label}：尚未定稿`)
        if (answer.stale) report.notes.push(`${label}：定稿後題目或判準有變，需複查`)
      }
    }
    return report
  }
}
