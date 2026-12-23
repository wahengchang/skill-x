// 把其他格式的題庫轉成 benchmarks/<題組>-review/，再用同一個網頁修訂。
// 原始檔案只讀不寫；已轉過的題目和答案不再覆寫，之後開啟只補新的。
import { createHash, randomBytes } from 'node:crypto'
import * as fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as YAML from '../vendor/yaml/index.js'
import { ADAPTERS } from '../adapters/index.mjs'
import { replaceInputs, Suite, UserError, within } from './suite.mjs'

const RECORD = 'source.json'
const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 12)
const lines = text => text.replace(/\r\n?/g, '\n')

// adapter 只拿得到讀取功能，路徑也不能離開題組或經過符號連結。
const reader = (root, suite) => {
  const text = relative => fs.readFileSync(within(root, suite, relative), 'utf8')
  return {
    text, json: relative => JSON.parse(text(relative)),
    list: relative => fs.readdirSync(within(root, suite, relative)).sort(),
    has: relative => { try { within(root, suite, relative); return true } catch { return false } },
  }
}
export const adapterFor = (root, suite, adapters = ADAPTERS) => adapters.find(adapter => adapter.detect(reader(root, suite)))

export function convert(root, suite, adapters = ADAPTERS) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(suite)) throw new UserError('匯入：suite 名稱不正確')
  const adapter = adapterFor(root, suite, adapters)
  if (!adapter) throw new UserError(`看不懂 benchmarks/${suite} 的格式。目前支援：cases/dev.yaml、${adapters.map(({ name }) => name).join('、')}。`)
  let items
  try { items = adapter.read(reader(root, suite)) } catch (error) { throw new UserError(`${adapter.name} 格式的內容讀不出來：${error.message}`) }
  if (!Array.isArray(items)) throw new UserError('匯入：來源須為題目清單')
  const ids = new Set()
  items = items.map((item, index) => {
    const id = item?.id
    const fail = field => { throw new UserError(`匯入 ${suite} 第 ${index + 1} 筆 ${id}：${field}`) }
    if (typeof id !== 'string' || !/^[A-Z][0-9]+$/.test(id) || ids.has(id)) fail('題號錯誤或重複')
    ids.add(id)
    if (typeof item.question !== 'string' || !item.question.trim()) fail('question 須為非空文字')
    if (item.source !== undefined && typeof item.source !== 'string') fail('source 須為文字')
    if (!Array.isArray(item.answers) || item.answers.some(a => typeof a !== 'string' || !a.trim())) fail('answers 須為非空文字的陣列')
    return { ...item, question: lines(item.question), source: lines(item.source ?? ''), answers: item.answers.map(lines) }
  })

  const target = suite + '-review', dir = path.join(root, 'benchmarks', target), fresh = !fs.existsSync(dir)
  // 第一次先在暫存目錄做完再換名，失敗不留半成品。
  const place = fresh ? `tmp-${randomBytes(6).toString('hex')}` : target, work = path.join(root, 'benchmarks', place)
  try {
    if (fresh) {
      fs.mkdirSync(path.join(work, 'cases'), { recursive: true })
      fs.writeFileSync(path.join(work, 'cases/dev.yaml'), '[]\n')
      fs.writeFileSync(path.join(work, RECORD), JSON.stringify({ from: suite, format: adapter.name, items: {} }))
      fs.writeFileSync(path.join(work, 'README.md'), `# ${target}\n\n題目與答案轉自 [${suite}](../${suite}/)，來源與授權同該目錄。用 \`$bench-review 開啟 ${suite}\` 評分和定稿，原始檔案不會改動。\n`)
    }
    const review = new Suite(root, place)
    let record, snapshot
    try { snapshot = review.read(RECORD); record = JSON.parse(snapshot) } catch { throw new UserError(`benchmarks/${target} 已存在，但不是由 ${suite} 轉來的`) }
    if (record?.from !== suite || record.format !== adapter.name || !record.items || typeof record.items !== 'object' || Array.isArray(record.items)) throw new UserError(`benchmarks/${target} 已存在，但不是由 ${suite} 轉來的`)

    // 上次若中斷，先完成相同來源的那一批。不得把舊來源的答案套到新題目。
    const batch = sha(items)
    const saveRecord = value => {
      const text = JSON.stringify(value, null, 2) + '\n'
      review.write(RECORD, text, () => {
        if (review.read(RECORD) !== snapshot) throw new UserError('匯入 source.json 已變更，請重新開啟')
      })
      snapshot = text
    }
    const resume = () => {
      const { pending } = record
      if (pending.batch !== batch || !Array.isArray(pending.files)) throw new UserError('匯入中斷後來源有變，請先恢復原來源再繼續')
      const checkDev = () => {
        const dev = review.read('cases/dev.yaml')
        if (sha(dev) !== pending.dev && !pending.files.some(f => f.file === 'cases/dev.yaml' && f.text === dev))
          throw new UserError('匯入 cases/dev.yaml：題目在中斷期間被改過，停止續作')
      }
      checkDev()
      for (const { file, before, text } of pending.files) {
        if (!/^(cases\/dev\.yaml|answers\/[A-Z][0-9]+\/[1-9][0-9]?\.md)$/.test(file) ||
            typeof text !== 'string' || (file !== 'cases/dev.yaml' && before !== null)) throw new UserError('匯入 source.json 的續作資料無效')
        const guard = () => {
          if (review.optional(file) !== before) throw new UserError(`匯入 ${file}：已有其他修改，停止續作`)
        }
        if (review.optional(file) !== text) review.write(file, text, guard)
      }
      const { added, changed, items: next } = pending
      checkDev()
      saveRecord({ from: suite, format: adapter.name, items: next })
      return { suite: target, added, changed }
    }
    if (record.pending) return resume()
    const added = [], changed = [], files = []
    const original = review.read('cases/dev.yaml')
    let dev = original
    const existing = new Map(review.cases().map(c => [c.id, c]))
    const next = { ...record.items }
    for (const { id, answers, ...item } of items) {
      const input = sha([item.question, item.source]), marks = answers.map(sha), known = record.items[id]
      if (known && (known.input !== input || known.answers.some((mark, i) => mark !== marks[i]))) changed.push(id)
      const extra = answers.slice(known?.answers.length ?? 0)
      if (known && !existing.has(id) && !extra.length) {
        if (!changed.includes(id)) changed.push(id)
        continue
      }
      if (!!known !== existing.has(id) || (!known && review.numbers(id).length)) throw new UserError(`匯入 ${target}/cases/dev.yaml：${id} 題號衝突或原轉入題目已遺失`)
      if (known && extra.length && (known.input !== input || sha([existing.get(id).question, existing.get(id).source]) !== input))
        throw new UserError(`匯入 ${target}/cases/dev.yaml：${id} question 或 source 已變，不能追加舊版答案`)
      if (!known) {
        const document = YAML.parseDocument(dev)
        document.contents.flow = false
        const { description, group, question, source } = item
        document.contents.add(document.createNode({ ...(description && { description }), ...(group && { group }), vars: { id, question, ...(source && { source }) } }))
        dev = replaceInputs(document.toString({ lineWidth: 0 }), new Map([[id, { question, source }]]))
      }
      let n = Math.max(0, ...review.numbers(id))
      if (n + extra.length > 99) throw new UserError(`匯入 answers/${id}：答案編號超過 99`)
      for (const answer of extra) files.push({ file: `answers/${id}/${++n}.md`, before: null,
        text: `---\nstatus: draft\nscore: null\nai_score: null\nreason: null\n---\n${answer.endsWith('\n') ? answer : answer + '\n'}` })
      if (!known || extra.length) added.push(id)
      // 只記下已轉入的部分。原始內容改過時保留舊記錄，下次仍會提醒。
      next[id] = { input: known?.input ?? input, answers: [...known?.answers ?? [], ...marks.slice(known?.answers.length ?? 0)] }
    }
    review.cases(dev)
    if (original !== dev) files.push({ file: 'cases/dev.yaml', before: original, text: dev })
    if (files.length) {
      record.pending = { batch, dev: sha(original), files, items: next, added, changed }
      saveRecord(record)
      resume()
    }
    if (fresh) fs.renameSync(work, dir)
    return { suite: target, added, changed }
  } finally { if (fresh) fs.rmSync(work, { recursive: true, force: true }) }
}

// 列出可以開啟的題組，包括需要先轉換的。
export function list(root) {
  let names = []
  try { names = fs.readdirSync(path.join(root, 'benchmarks')).sort() } catch { /* 沒有 benchmarks */ }
  return names.filter(name => /^[a-z0-9][a-z0-9-]*$/.test(name) && fs.statSync(path.join(root, 'benchmarks', name)).isDirectory()
    && (reader(root, name).has('cases/dev.yaml') || adapterFor(root, name)))
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [root, suite, mode] = process.argv.slice(2)
  try {
    if (!suite) console.log(list(root).join(' '))
    else if (!/^[a-z0-9][a-z0-9-]*$/.test(suite) || !fs.existsSync(path.join(root, 'benchmarks', suite))) throw new UserError(`找不到題組：benchmarks/${suite}`)
    else if (reader(root, suite).has('cases/dev.yaml')) console.log(suite)
    else if (mode === '--check' || mode === '--ready') {
      if (!adapterFor(root, suite) || !fs.existsSync(path.join(root, 'benchmarks', suite + '-review'))) throw new UserError('這個題組還沒轉換，請先開啟一次')
      console.log(suite + '-review')
    } else {
      const { suite: target, added, changed } = convert(root, suite)
      if (added.length) console.error(`已轉入 ${added.join('、')}，存在 benchmarks/${target}。原始檔案沒有改動。`)
      if (changed.length) console.error(`注意：${changed.join('、')} 的原始內容改過或目標題已刪除。已轉入的版本保持不變。`)
      console.log(target)
    }
  } catch (error) {
    console.error(error instanceof UserError ? error.message : error)
    process.exitCode = 1
  }
}
