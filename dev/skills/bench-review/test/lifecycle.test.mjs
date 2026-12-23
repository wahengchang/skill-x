import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, afterEach, test } from 'node:test'
import { Suite, newAnswer } from '../scripts/suite.mjs'
import { Rewriter } from '../scripts/rewrite.mjs'
import { convert } from '../scripts/import.mjs'
import { validateReview } from '../scripts/review.mjs'

let root, dir, suite, rows
const put = (file, text) => fs.writeFileSync(path.join(dir, file), text)
const get = file => fs.readFileSync(path.join(dir, file), 'utf8')
const file = 'answers/A1/1.md'
const dev = 'cases/dev.yaml'
const read = () => suite.answer(suite.case('A1'), 1)
const confirm = () => {
  const { basis, rules } = suite.case('A1')
  return suite.save('A1', 1, { basis, rules, hash: read().hash, body: '低分反例', reason: '缺判法', score: 1, status: 'confirmed' })
}
const convertRows = () => convert(root, 'source', [{ name: 'demo', detect: () => true, read: () => rows }])
const snapshot = () => fs.readdirSync(dir, { recursive: true }).sort()
  .filter(name => fs.statSync(path.join(dir, name)).isFile()).map(name => [name, get(name)])
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'management-'))
  rows = [{ id: 'A1', question: '題目', answers: ['低分反例'] }]
  convertRows()
  suite = new Suite(root, 'source-review')
  dir = suite.dir
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

test('匯入、未評保存、定稿、重寫範例與評測前檢查各有適用條件', () => {
  assert.deepEqual(read().meta, { status: 'draft', score: null, ai_score: null, reason: null })
  const before = get(file)
  suite.save('A1', 1, { hash: read().hash, status: 'draft', reason: '', body: read().body })
  assert.equal(get(file), before)
  assert.throws(() => suite.ready(), /rubric.md/)
  put('rubric.md', '正確才給分\n')
  assert.throws(() => suite.ready(), /有效定稿/)
  assert.equal(suite.ready({ minReferences: 0 })[0].references.length, 0)
  const old = suite.case('A1')
  put('rubric.md', '改過的規則\n')
  assert.throws(() => suite.save('A1', 1, { ...old, status: 'confirmed', hash: read().hash }), /重新檢視/)
  const saved = confirm()
  assert.equal(saved.stale, false)
  const rewrite = new Rewriter(suite)
  assert.equal(rewrite.examples(suite.case('A1'))[0].score, 1)
  const [ready] = suite.ready()
  assert.equal(ready.references[0].approval, saved.meta.approval_hash)
  for (const f of [file, 'README.md', 'rubric.md']) put(f, get(f).replaceAll('\n', '\r\n'))
  assert.deepEqual(suite.ready(), [ready])
  for (const [name, from, to] of [
    [file, '低分反例', '替換'], [file, 'score: 1', 'score: 2'], [file, '缺判法', '改過'],
    [file, /approval_hash: [a-f0-9]+\r?\n/, ''], [dev, '題目', '新題目'],
    ['README.md', '#', '##'], ['rubric.md', '規則', '標準'],
  ]) {
    const text = get(name)
    put(name, text.replace(from, to))
    assert.equal(read().stale, true, name)
    assert.equal(suite.check().confirmed, 0)
    assert.deepEqual(rewrite.examples(suite.case('A1')), [])
    assert.throws(() => suite.ready(), /複查/)
    assert.equal(get(name), text.replace(from, to))
    put(name, text)
  }
})

test('精確版本、零分、跨題、歷史與校準預期', () => {
  put('rubric.md', '0 或 1')
  confirm()
  const current = () => suite.ready({ scale: [0, 1] })
  const { suite: name, id, version } = current()[0]
  const run = { suite: name, id, version, runId: 'run-1', body: '實際作答' }
  const review = { suite: name, id, version, runId: 'run-1', score: 0, reason: '錯誤', rater: '評審甲',
    reviewId: 'r1', answerHash: createHash('sha256').update(run.body).digest('hex') }
  const actual = validateReview(current(), run, { ...review, expected: 1 })
  assert.deepEqual(actual, review)
  for (const patch of [{ id: 'A2' }, { version: 'old' }, { answerHash: 'x' }, { runId: 'x' },
    { score: undefined }, { score: null }, { score: '0' }, { score: 2 }, { reason: ' ' }])
    assert.throws(() => validateReview(current(), run, { ...review, ...patch }))
  const history = [actual]
  assert.throws(() => validateReview(current(), run, review, history), /reviewId/)
  const again = validateReview(current(), { ...run, runId: 'run-2' }, { ...review, runId: 'run-2', reviewId: 'r2', score: 1 }, history)
  assert.deepEqual([...history, again].map(x => x.score), [0, 1])
  put('rubric.md', '新版')
  confirm()
  assert.throws(() => validateReview(current(), run, review), /version/)
})

test('匯入預檢擋下來源錯型、撞號、超額及題版不符，保留人工資料', () => {
  put(dev, get(dev) + '- vars: {id: A2, question: 人工提供}\n')
  const before = snapshot()
  const initial = { ...rows[0], answers: ['低分反例', '新增'] }
  for (const bad of [{ id: 'A2' }, { id: 'A1' }, { question: null }, { question: 3 }, { source: 42 },
    { answers: [1] }, { answers: [' '] }, { answers: Array(100).fill('x') }]) {
    rows = [initial, { id: 'A3', question: '新增', answers: [], ...bad }]
    assert.throws(convertRows)
    assert.deepEqual(snapshot(), before)
  }
  rows = [{ ...initial, question: '改過題目' }]
  assert.throws(convertRows, /question/)
  assert.deepEqual(snapshot(), before)
})

for (let cut = 1; cut <= 5; cut++) test('匯入寫入點 ' + cut + ' 中斷後可續作且不重複', t => {
  rows[0].answers.push('新增')
  rows.push({ id: 'A2', question: '第二題', answers: ['新作答'] })
  const write = Suite.prototype.write
  let count = 0
  const stub = t.mock.method(Suite.prototype, 'write', function (...args) {
    write.apply(this, args)
    if (++count === cut) throw Error('中斷')
  })
  assert.throws(convertRows, /中斷/)
  stub.mock.restore()
  if (cut < 5) assert.throws(() => suite.cases(), /尚未完成/)
  convertRows()
  const after = snapshot()
  assert.deepEqual(suite.numbers('A1'), [1, 2])
  assert.deepEqual(suite.numbers('A2'), [1])
  assert.deepEqual(convertRows().added, [])
  assert.deepEqual(snapshot(), after)
  fs.rmSync(dir, { recursive: true })
  convertRows()
  assert.deepEqual(snapshot(), after)
})

test('已移除的目標題不再建立，有新答案時要求先核對原題', () => {
  put(dev, '[]\n')
  rows.push({ id: 'A2', question: '新題', answers: ['新答'] })
  const result = convertRows()
  assert.deepEqual(result.changed, ['A1'])
  assert.deepEqual(suite.cases().map(item => item.id), ['A2'])
  const before = snapshot()
  rows[0].answers.push('追加')
  assert.throws(convertRows, /題號衝突/)
  assert.deepEqual(snapshot(), before)
})

test('AI 起草不把缺少的正文或理由轉成字串', () => {
  for (const patch of [{ reason: undefined }, { body: 123 }, { score: null }, { score: 0 }])
    assert.throws(() => newAnswer({ body: '答', score: 1, reason: '理由', ...patch }))
  for (const spec of ['question: 12', 'question: q, source: false', 'question: null', 'question: ""']) {
    put(dev, '- vars: {id: A1, ' + spec + '}\n')
    assert.throws(() => suite.cases(), /vars\./)
  }
})
