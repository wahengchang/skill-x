import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { parseAnswer, Suite, updateAnswer } from '../scripts/suite.mjs'
import { createServer, preferredPort } from '../scripts/server.mjs'

const DRAFT = { status: 'draft', score: 3, ai_score: 3, depth: 'fit', reason: '理由：含 # 與 "引號"', origin: 'ai-draft' }
const BODY = '第一行\n\n  ├─ 縮排\n---\n結尾\n'
const formatAnswer = (meta, body) => `---\n${Object.entries(meta).map(([key, value]) => `${key}: ${JSON.stringify(value)}\n`).join('')}---\n${body.replace(/\n*$/, '\n')}`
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
const input = patch => ({ id: 'S01', n: 1, hash: current().hash, status: 'draft', score: 2, depth: 'too_deep', reason: '新理由', body: BODY, basis: suite.case('S01').basis, ...patch })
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
  const { meta, body } = parseAnswer(updateAnswer(formatAnswer({ status: 'draft' }, 'x'), DRAFT, BODY))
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

test('題目可以分組，group 不影響 basis，寫錯或只寫一部分會拒絕', async () => {
  const cases = path.join(dir, 'cases/dev.yaml'), plain = fs.readFileSync(cases, 'utf8'), { basis } = suite.case('S01')
  assert.equal(suite.case('S01').group, undefined)
  const both = plain.replace('- description', '- group: light\n  description').replace('- vars', '- group: heavy\n  vars')
  fs.writeFileSync(cases, both)
  const { cases: list } = JSON.parse((await send('GET', '/api/suite')).text)
  assert.deepEqual(list.map(item => item.group), ['light', 'heavy'])
  assert.equal(suite.case('S01').basis, basis)
  for (const wrong of [both.replace('group: heavy', 'group: "<b>"'), both.replace('group: heavy', 'group: 3'), both.replace('- group: heavy\n  vars', '- vars')]) {
    fs.writeFileSync(cases, wrong)
    assert.throws(() => suite.cases(), /group/)
  }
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

test('題目或判準在開頁後改變，不能直接定稿', () => {
  const stale = input({ status: 'confirmed' }), before = fs.readFileSync(file(), 'utf8')
  const rubric = path.join(dir, 'rubric.md'), old = fs.readFileSync(rubric, 'utf8')
  fs.writeFileSync(rubric, old.replace('乙。', '新條件。'))
  assert.throws(() => suite.save('S01', 1, stale), error => error.code === 409 && error.data.basis)
  assert.throws(() => suite.save('S01', 1, { ...stale, basis: undefined }), /標準/)
  assert.equal(fs.readFileSync(file(), 'utf8'), before)
  fs.writeFileSync(rubric, old.replace('祕密條件', '無關的變動'))
  assert.equal(suite.save('S01', 1, stale).meta.status, 'confirmed')
})

test('網頁無法修正的欄位錯誤不會被定稿覆寫', () => {
  for (const bad of ['reason: {because: MISSING}', 'reason: [a]', 'reason: 好\nai_score: 9']) {
    const text = `---\nstatus: draft\nscore: 3\ndepth: fit\n${bad}\n---\n結尾\n`
    fs.writeFileSync(file(), text)
    assert.equal(current().broken, true)
    assert.throws(() => suite.save('S01', 1, input({ status: 'confirmed' })), /直接修正檔案/)
    assert.equal(fs.readFileSync(file(), 'utf8'), text)
  }
  fs.writeFileSync(file(), formatAnswer(DRAFT, BODY))
  assert.throws(() => suite.save('S01', 1, input({ reason: { a: 1 } })), /須為文字/)
})

test('只改有變動的部分：註解、CRLF、尾端空行與理由空白都保留', () => {
  const text = '---\r\n# 開頭註解\r\nstatus: draft # 我的註記\r\nscore: 3\r\nai_score: 3\r\ndepth: fit\r\nreason: " why "\r\n---\r\nbody\r\n\r\n'
  fs.writeFileSync(file(), text)
  const same = patch => input({ score: 3, depth: 'fit', reason: ' why ', body: 'body\n\n', ...patch })
  suite.save('S01', 1, same())
  assert.equal(fs.readFileSync(file(), 'utf8'), text)
  suite.save('S01', 1, same({ score: 2 }))
  assert.equal(fs.readFileSync(file(), 'utf8'), text.replace('score: 3\r\nai', 'score: 2\r\nai'))
  suite.save('S01', 1, same({ status: 'confirmed' }))
  suite.save('S01', 1, same())
  assert.equal(fs.readFileSync(file(), 'utf8'), text)
})

test('理由改成需要引號的內容再改回，檔案與原本相同', () => {
  const text = '---\nstatus: draft\nscore: 3\ndepth: fit\nreason: 原本的理由\n---\nbody\n'
  fs.writeFileSync(file(), text)
  const same = reason => input({ score: 3, depth: 'fit', body: 'body\n', reason })
  for (const reason of ['含: 冒號 # 井號', 'true', '多行\n第二行']) {
    assert.equal(suite.save('S01', 1, same(reason)).meta.reason, reason)
    suite.save('S01', 1, same('原本的理由'))
    assert.equal(fs.readFileSync(file(), 'utf8'), text)
  }
})

test('不影響其他欄位：錨點、別名、長數字與型別標籤', () => {
  const write = head => { const text = `---\nstatus: draft\n${head}\ndepth: fit\n---\nbody\n`; fs.writeFileSync(file(), text); return text }
  const save = patch => suite.save('S01', 1, input({ score: 3, depth: 'fit', reason: 'abc', body: 'body\n', ...patch }))
  for (const head of ['score: &n 3\nai_score: *n\nreason: abc', 'score: 3\nreason: &r abc\norigin: *r', 'score: !!str "3"\nreason: abc']) {
    const text = write(head)
    assert.throws(() => save({ score: 2, reason: 'xyz' }), error => error.code === 422 && /特殊的 YAML/.test(error.message))
    assert.equal(fs.readFileSync(file(), 'utf8'), text)
  }
  const alias = write('ai_score: &n 3\nscore: *n\nreason: abc')
  save({ score: 2 })
  assert.equal(fs.readFileSync(file(), 'utf8'), alias.replace('*n', '2'))
  write('score: 3 # 註\norigin: 9999999999999999999\nother: 9007199254740993\nreason: >-\n  abc')
  save({ score: 2, reason: '第一行\n第二行: #' })
  assert.match(fs.readFileSync(file(), 'utf8'), /score: 2 # 註\norigin: 9999999999999999999\nother: 9007199254740993\n/)
  assert.equal(current().meta.reason, '第一行\n第二行: #')
  save()
  assert.equal(current().meta.reason, 'abc')
  const noted = write('score: 3\nreason: |- # 手寫備註\n  abc')
  save({ reason: 'xyz' })
  assert.equal(fs.readFileSync(file(), 'utf8'), noted.replace('|- # 手寫備註\n  abc', 'xyz # 手寫備註'))
  const block = write('score: 3\nreason: abc\nbasis: |-\n  old\n# 獨立註解')
  save({ score: 2 })
  assert.equal(fs.readFileSync(file(), 'utf8'), block.replace('basis: |-\n  old\n', '').replace('score: 3', 'score: 2'))
  write('score: 3\nreason: # 還沒寫')
  assert.equal(save({ reason: '補上' }).meta.reason, '補上')
})

test('長篇中文與 emoji 完整傳給初篩', async () => {
  fs.writeFileSync(path.join(dir, 'checks.cjs'), "module.exports=o=>({pass:/^(字😀)+$/u.test(o),reason:String(o.length)})\n")
  assert.deepEqual(await suite.precheck('S01', '字😀'.repeat(40000)), { pass: true, reason: '120000' })
})

test('--check 分辨格式錯誤與尚未定稿', () => {
  assert.deepEqual(suite.check().errors, [])
  fs.writeFileSync(file(), '沒有欄位')
  assert.equal(suite.check().errors.length, 1)
})
