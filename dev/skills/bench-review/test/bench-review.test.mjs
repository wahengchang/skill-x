import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { formatAnswer, parseAnswer, Suite } from '../scripts/suite.mjs'
import { createServer, preferredPort } from '../scripts/server.mjs'

const DRAFT = { status: 'draft', score: 3, ai_score: 3, depth: 'fit', reason: '理由：含 # 與 "引號"', origin: 'ai-draft' }
const BODY = '第一行\n\n  ├─ 縮排\n---\n結尾\n'
let root, dir, suite, server, token, port

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bench-review-')))
  dir = path.join(root, 'benchmarks/demo')
  fs.mkdirSync(path.join(dir, 'cases'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'answers/S01'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'cases/dev.yaml'), '- description: 一\n  vars: {id: S01, question: 問, source: &s 規格}\n- vars: {id: S02, question: 問二, source: *s}\n')
  fs.writeFileSync(path.join(dir, 'rubric.md'), '| 題號 | 初篩 | 條件 |\n| --- | --- | --- |\n| S01 | 甲 | 乙。 |\n| X99 | 祕密初篩 | 祕密條件 |\n')
  fs.writeFileSync(path.join(dir, 'checks.cjs'), "module.exports=(o,c)=>({pass:o.includes('結尾'),reason:c.vars.id})\n")
  fs.writeFileSync(path.join(dir, 'answers/S01/1.md'), formatAnswer(DRAFT, BODY))
  suite = new Suite(root, 'demo')
  ;({ server, token } = createServer(suite))
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  port = server.address().port
})
afterEach(() => { server.close(); fs.rmSync(root, { recursive: true, force: true }) })

const file = () => path.join(dir, 'answers/S01/1.md')
const current = () => suite.answer(suite.case('S01'), 1)
const input = patch => ({ id: 'S01', n: 1, hash: current().hash, status: 'draft', score: 2, depth: 'too_deep', reason: '新理由', body: BODY, ...patch })
// 用 http 而非 fetch，才能指定 Host 與 Origin。
const send = (method, url, { headers = {}, data } = {}) => new Promise((resolve, reject) => {
  const base = { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, 'X-Token': token, 'Content-Type': 'application/json' }
  const all = Object.fromEntries(Object.entries({ ...base, ...headers }).filter(([, value]) => value !== null))
  const request = http.request({ host: '127.0.0.1', port, method, path: url, headers: all }, response => {
    let text = ''
    response.on('data', chunk => { text += chunk }).on('end', () => resolve({ status: response.statusCode, headers: response.headers, text }))
  }).on('error', reject)
  request.end(data && JSON.stringify(data))
})

test('存檔格式可以來回轉換，內文不變', () => {
  const { meta, body } = parseAnswer(formatAnswer(DRAFT, BODY))
  assert.deepEqual(meta, DRAFT)
  assert.equal(body, BODY)
})

test('保存草稿只改指定欄位，ai_score 與來源不變', async () => {
  const result = await send('PUT', '/api/answer', { data: input({ ai_score: 1, origin: 'x' }) })
  assert.equal(result.status, 200)
  assert.deepEqual(current().meta, { ...DRAFT, score: 2, depth: 'too_deep', reason: '新理由' })
  assert.deepEqual(fs.readdirSync(path.dirname(file())), ['1.md'])
})

test('定稿後判準改變會標示需複查，改回草稿會移除 basis', () => {
  suite.save('S01', 1, input({ status: 'confirmed' }))
  assert.equal(current().stale, false)
  const rubric = path.join(dir, 'rubric.md')
  fs.writeFileSync(rubric, fs.readFileSync(rubric, 'utf8').replace('祕密條件', '別的祕密'))
  assert.equal(current().stale, false)
  fs.writeFileSync(rubric, fs.readFileSync(rubric, 'utf8').replace('乙。', '乙。丙。'))
  assert.equal(current().stale, true)
  suite.save('S01', 1, input())
  assert.equal(current().meta.basis, undefined)
})

test('檔案被外部修改時不覆蓋，並回傳現在的版本', async () => {
  const data = input()
  const outside = formatAnswer(DRAFT, '外部版本')
  fs.writeFileSync(file(), outside)
  const result = await send('PUT', '/api/answer', { data })
  assert.equal(result.status, 409)
  assert.equal(JSON.parse(result.text).current.body, '外部版本\n')
  assert.equal(fs.readFileSync(file(), 'utf8'), outside)
})

test('不完整的內容不能保存', async () => {
  const before = current().hash
  for (const patch of [{ score: 5 }, { score: '3' }, { reason: ' ' }, { depth: 'x' }, { body: '\n' }, { status: 'golden' }]) {
    assert.equal((await send('PUT', '/api/answer', { data: input(patch) })).status, 422)
  }
  assert.equal(current().hash, before)
})

test('缺少 token、來源或 Host 不符都被拒絕', async () => {
  const before = current().hash, data = input()
  for (const headers of [{ 'X-Token': null }, { 'X-Token': 'x' }, { Origin: 'http://evil.example' }, { Origin: null }, { Origin: 'null' }, { Host: `localhost:${port}` }, { Host: 'evil.example' }]) {
    assert.equal((await send('PUT', '/api/answer', { headers, data })).status, 403)
  }
  assert.equal((await send('GET', '/api/suite', { headers: { 'X-Token': null } })).status, 403)
  assert.equal((await send('PUT', '/api/answer', { headers: { 'Content-Type': 'text/plain' }, data })).status, 415)
  assert.equal(current().hash, before)
})

test('不能寫到指定答案以外的檔案', async () => {
  for (const patch of [{ id: '../S01' }, { id: 'X99' }, { id: 'S02' }, { n: 2 }, { n: '1' }, { n: '../../rubric' }]) {
    assert.equal((await send('PUT', '/api/answer', { data: input(patch) })).status, 404)
  }
  assert.equal((await send('GET', '/../scripts/server.mjs')).status, 404)
  assert.throws(() => new Suite(root, '../demo'))
})

test('拒絕符號連結的檔案與目錄', async () => {
  const outside = path.join(root, 'outside.md'), data = input()
  fs.renameSync(file(), outside)
  fs.symlinkSync(outside, file())
  assert.equal((await send('PUT', '/api/answer', { data })).status, 403)
  assert.equal((await send('GET', '/api/case?id=S01')).status, 403)
  fs.renameSync(path.join(dir, 'answers'), path.join(root, 'moved'))
  fs.symlinkSync(path.join(root, 'moved'), path.join(dir, 'answers'))
  assert.throws(() => suite.numbers('S01'), /符號連結/)
})

test('任何回應都不含 dev.yaml 以外的題目', async () => {
  const all = [await send('GET', '/api/suite'), await send('GET', '/api/case?id=S01'), await send('GET', '/api/case?id=X99'), await send('PUT', '/api/answer', { data: input() })]
  for (const { text } of all) assert.doesNotMatch(text, /祕密|X99/)
  assert.doesNotMatch(JSON.stringify(suite.check()), /祕密|X99/)
})

test('初篩使用題號與內文，且不能讀其他檔案', async () => {
  assert.deepEqual(await suite.precheck('S01', '結尾'), { pass: true, reason: 'S01' })
  fs.writeFileSync(path.join(dir, 'checks.cjs'), "module.exports=()=>({pass:true,reason:require('fs').readFileSync(__dirname+'/rubric.md','utf8')})\n")
  assert.equal((await suite.precheck('S01', '')).pass, null)
})

test('頁面禁止行內腳本與外部資源', async () => {
  const { headers } = await send('GET', '/')
  assert.match(headers['content-security-policy'], /default-src 'none'; script-src 'self'/)
})

test('同一題組固定使用同一個埠號', () => {
  assert.equal(preferredPort(root, 'demo'), preferredPort(root, 'demo'))
  assert.notEqual(preferredPort(root, 'demo'), preferredPort(root, 'other'))
  assert.ok(preferredPort(root, 'demo') >= 20000 && preferredPort(root, 'demo') < 32000)
})

test('--check 分辨格式錯誤與尚未定稿', () => {
  assert.deepEqual(suite.check().errors, [])
  fs.writeFileSync(file(), '沒有欄位')
  assert.equal(suite.check().errors.length, 1)
})
