import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, test } from 'node:test'
import MarkdownIt from '../vendor/markdown-it/markdown-it.esm.min.mjs'
import { ADAPTERS } from '../adapters/index.mjs'
import { convert, list } from '../scripts/import.mjs'
import { configure, rendererFor } from '../ui/render.js'
import { promptOf } from '../ui/prompt.js'
import { parseAnswer, replaceInputs, Suite, updateAnswer } from '../scripts/suite.mjs'
import { cell, nextSuite, overview } from '../ui/list.js'
import { createServer, library, preferredPort } from '../scripts/server.mjs'

const DRAFT = { status: 'draft', score: 3, ai_score: 3, reason: '理由：含 # 與 "引號"', origin: 'ai-draft' }
const BODY = '第一行\n\n  ├─ 縮排\n---\n結尾\n'
const formatAnswer = (meta, body) => `---\n${Object.entries(meta).map(([key, value]) => `${key}: ${JSON.stringify(value)}\n`).join('')}---\n${body.replace(/\n*$/, '\n')}`
let root, dir, suite, server, token, port, rewriter, ask

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bench-review-')))
  dir = path.join(root, 'benchmarks/demo')
  fs.mkdirSync(path.join(dir, 'cases'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'answers/S01'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'cases/dev.yaml'), '- description: 一\n  vars: {id: S01, question: 問, source: &s 規格}\n- vars: {id: S02, question: 問二, source: *s}\n')
  fs.writeFileSync(path.join(dir, 'cases/holdout.yaml'), '- vars: {id: X99, question: 祕密}\n')
  fs.writeFileSync(path.join(dir, 'answers/S01/1.md'), formatAnswer(DRAFT, BODY))
  suite = new Suite(root, 'demo')
  ;({ server, token, rewriter } = createServer(suite, { ask: (...args) => ask(...args), backups: path.join(root, 'backups') }))
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  port = server.address().port
})
afterEach(() => { server.close(); fs.rmSync(root, { recursive: true, force: true }) })

const file = () => path.join(dir, 'answers/S01/1.md')
const current = () => suite.answer(suite.case('S01'), 1)
const input = patch => ({ id: 'S01', n: 1, hash: current().hash, status: 'draft', score: 2, reason: '新理由', body: BODY, basis: suite.case('S01').basis, ...patch })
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
  assert.deepEqual(current().meta, { ...DRAFT, score: 2, reason: '新理由' })
  assert.deepEqual(fs.readdirSync(path.dirname(file())), ['1.md'])
})

test('定稿後題目或背景改變會標示需複查，改名稱不會，改回草稿會移除 basis', () => {
  suite.save('S01', 1, input({ status: 'confirmed' }))
  const cases = path.join(dir, 'cases/dev.yaml'), old = fs.readFileSync(cases, 'utf8')
  fs.writeFileSync(cases, old.replace('description: 一', 'description: 新名稱'))
  assert.deepEqual([current().stale, suite.case('S01').description, suite.case('S02').description], [false, '新名稱', ''])
  for (const next of [old.replace('question: 問,', 'question: 新題目,'), old.replace('規格', '新背景')]) {
    fs.writeFileSync(cases, next)
    assert.equal(current().stale, true)
  }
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
  for (const patch of [{ score: 5 }, { score: '3' }, { status: 'confirmed', reason: ' ' }, { status: 'confirmed', score: undefined }, { body: '\n' }, { status: 'golden' }]) {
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
  for (const patch of [{ id: '../S01' }, { id: 'X99' }, { id: 'S02' }, { n: 2 }, { n: '1' }, { n: '../../cases/dev' }]) {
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

test('題號重複會拒絕，題目空白由 --check 報錯', () => {
  const cases = path.join(dir, 'cases/dev.yaml')
  fs.writeFileSync(cases, '- vars: {id: S01, question: 甲}\n- vars: {id: S01, question: 乙}\n')
  assert.throws(() => suite.cases(), /題號重複：S01/)
  fs.writeFileSync(cases, '- vars: {id: S01, question: " "}\n- vars: {id: S02}\n')
  assert.deepEqual(suite.check().errors, ['S01：題目空白', 'S02：題目空白'])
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

test('題目或背景在開頁後改變，不能直接定稿', () => {
  const stale = input({ status: 'confirmed' }), before = fs.readFileSync(file(), 'utf8')
  const cases = path.join(dir, 'cases/dev.yaml'), old = fs.readFileSync(cases, 'utf8')
  fs.writeFileSync(cases, old.replace('規格', '新背景'))
  assert.throws(() => suite.save('S01', 1, stale), error => error.code === 409 && error.data.basis)
  assert.throws(() => suite.save('S01', 1, { ...stale, basis: undefined }), /題目或背景/)
  assert.equal(fs.readFileSync(file(), 'utf8'), before)
  fs.writeFileSync(cases, old.replace('問二', '別題的變動'))
  assert.equal(suite.save('S01', 1, stale).meta.status, 'confirmed')
})

test('網頁無法修正的欄位錯誤不會被定稿覆寫', () => {
  for (const bad of ['reason: {because: MISSING}', 'reason: [a]']) {
    const text = `---\nstatus: draft\nscore: 3\n${bad}\n---\n結尾\n`
    fs.writeFileSync(file(), text)
    assert.equal(current().broken, true)
    assert.throws(() => suite.save('S01', 1, input({ status: 'confirmed' })), /Fix the file directly/)
    assert.equal(fs.readFileSync(file(), 'utf8'), text)
  }
  fs.writeFileSync(file(), formatAnswer(DRAFT, BODY))
  assert.throws(() => suite.save('S01', 1, input({ reason: { a: 1 } })), /must be text/)
})

test('只改有變動的部分：註解、CRLF、尾端空行與理由空白都保留', () => {
  const text = '---\r\n# 開頭註解\r\nstatus: draft # 我的註記\r\nscore: 3\r\nai_score: 3\r\r\nreason: " why "\r\n---\r\nbody\r\n\r\n'
  fs.writeFileSync(file(), text)
  const same = patch => input({ score: 3, reason: ' why ', body: 'body\n\n', ...patch })
  suite.save('S01', 1, same())
  assert.equal(fs.readFileSync(file(), 'utf8'), text)
  suite.save('S01', 1, same({ score: 2 }))
  assert.equal(fs.readFileSync(file(), 'utf8'), text.replace('score: 3\r\nai', 'score: 2\r\nai'))
  suite.save('S01', 1, same({ status: 'confirmed' }))
  suite.save('S01', 1, same())
  assert.equal(fs.readFileSync(file(), 'utf8'), text)
})

test('理由改成需要引號的內容再改回，檔案與原本相同', () => {
  const text = '---\nstatus: draft\nscore: 3\nreason: 原本的理由\n---\nbody\n'
  fs.writeFileSync(file(), text)
  const same = reason => input({ score: 3, body: 'body\n', reason })
  for (const reason of ['含: 冒號 # 井號', 'true', '多行\n第二行']) {
    assert.equal(suite.save('S01', 1, same(reason)).meta.reason, reason)
    suite.save('S01', 1, same('原本的理由'))
    assert.equal(fs.readFileSync(file(), 'utf8'), text)
  }
})

test('不影響其他欄位：錨點、別名、長數字與型別標籤', () => {
  const write = head => { const text = `---\nstatus: draft\n${head}\n---\nbody\n`; fs.writeFileSync(file(), text); return text }
  const save = patch => suite.save('S01', 1, input({ score: 3, reason: 'abc', body: 'body\n', ...patch }))
  for (const head of ['score: &n 3\nai_score: *n\nreason: abc', 'score: 3\nreason: &r abc\norigin: *r', 'score: !!str "3"\nreason: abc']) {
    const text = write(head)
    assert.throws(() => save({ score: 2, reason: 'xyz' }), error => error.code === 422 && /cannot be edited safely/.test(error.message))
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

test('--check 分辨格式錯誤與尚未定稿', () => {
  assert.deepEqual(suite.check().errors, [])
  fs.writeFileSync(file(), '沒有欄位')
  assert.equal(suite.check().errors.length, 1)
})

test('只有題目和答案也能開啟與定稿，不認得的欄位與寫錯的 ai_score 不影響', async () => {
  fs.writeFileSync(path.join(dir, 'cases/dev.yaml'), '- vars: {id: S01, question: 只有題目}\n')
  const text = '---\nstatus: draft\nscore: 3\nreason: 好\nai_score: 9\ndepth: 舊欄位\n---\n答案\n'
  fs.writeFileSync(file(), text)
  const { status, text: reply } = await send('GET', '/api/case?id=S01'), item = JSON.parse(reply)
  assert.deepEqual([status, item.source, item.description, item.answers[0].problems], [200, '', '', []])
  suite.save('S01', 1, input({ score: 3, reason: '好', body: '答案\n', status: 'confirmed' }))
  assert.equal(fs.readFileSync(file(), 'utf8'), text.replace('draft', 'confirmed').replace('舊欄位', `舊欄位\nbasis: ${suite.case('S01').basis}\napproval_hash: ${current().meta.approval_hash}`))
})

test('open.sh：路徑含空格可以啟動，錯誤時立刻說明原因', async () => {
  const script = fileURLToPath(new URL('../scripts/open.sh', import.meta.url)), project = path.join(root, '有 空格')
  const run = (cwd, ...args) => spawnSync('/bin/sh', [script, ...args], { cwd, encoding: 'utf8', timeout: 15000, env: { ...process.env, PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, GIT_CEILING_DIRECTORIES: root, HOME: root } })
  fs.mkdirSync(project)
  assert.match(run('/usr', 'demo').stderr, /找不到 benchmarks\//)
  spawnSync('git', ['init', '-q', project])
  assert.match(run(project).stderr, /還沒有可以評分的題組/)
  fs.cpSync(path.join(root, 'benchmarks'), path.join(project, 'benchmarks'), { recursive: true })
  assert.match(run(project, 'nope').stderr, /找不到題組.*\n現有題組：demo/)
  const { stdout } = run(project, 'demo'), [base, key] = /(http:\S+)\/#(\w+)\/demo$/.exec(stdout.trim()).slice(1)
  const stopped = await fetch(base + '/api/stop', { method: 'POST', headers: { Origin: base, 'X-Token': key } })
  assert.equal(stopped.status, 200)
  await new Promise(done => setTimeout(done, 300))
  fs.writeFileSync(path.join(project, 'benchmarks/demo/cases/dev.yaml'), '不是清單')
  const began = Date.now(), failed = run(project, 'demo')
  assert.equal(failed.status, 1)
  assert.match(failed.stderr, /dev\.yaml 不是題目清單/)
  assert.ok(Date.now() - began < 5000)
})

test('open.sh --ready 可單獨預檢一題，其他題的草稿不擋單題，也不放行整組', () => {
  assert.equal(spawnSync('git', ['init', '-q', root]).status, 0)
  const script = fileURLToPath(new URL('../scripts/open.sh', import.meta.url))
  const run = (...args) => spawnSync('/bin/sh', [script, 'demo', '--ready', ...args], {
    cwd: root, encoding: 'utf8', timeout: 15000, env: { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: root },
  })
  fs.writeFileSync(path.join(dir, 'rubric.md'), '測試用判準')
  suite.save('S01', 1, input({ status: 'confirmed', rules: suite.case('S01').rules }))
  fs.mkdirSync(path.join(dir, 'answers/S02'))
  fs.writeFileSync(path.join(dir, 'answers/S02/1.md'), formatAnswer(DRAFT, BODY))
  const saved = fs.readFileSync(file(), 'utf8')
  const one = run('S01')
  assert.equal(one.status, 0, one.stderr)
  assert.deepEqual(JSON.parse(one.stdout), suite.ready({ caseId: 'S01' }))
  for (const [args, error] of [[[], /S02.*有效定稿/], [['S02'], /S02.*有效定稿/],
    [['X99'], /沒有這一題/], [[''], /用法/], [['S01', 'S02'], /用法/]]) {
    const result = run(...args)
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, error)
    assert.equal(result.stdout, '')
  }
  assert.equal(fs.readFileSync(file(), 'utf8'), saved)
})

test('安裝腳本：可重複執行，不覆蓋不同的副本或別的同名 skill', () => {
  const script = fileURLToPath(new URL('../../../../scripts/install-bench-review.sh', import.meta.url))
  const home = path.join(root, '新 home'), dest = path.join(home, '.agents/skills/bench-review'), link = path.join(home, '.claude/skills/bench-review')
  const run = (...args) => spawnSync('/bin/sh', [script, ...args], { encoding: 'utf8', env: { ...process.env, HOME: home } })
  fs.mkdirSync(home)
  for (let i = 0; i < 2; i++) assert.equal(run().status, 0)
  assert.equal(fs.realpathSync(link), fs.realpathSync(dest))
  assert.ok(fs.existsSync(path.join(link, 'SKILL.md')))
  fs.appendFileSync(path.join(dest, 'SKILL.md'), '手動修改')
  const refused = run()
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /SKILL\.md[\s\S]*--replace/)
  assert.match(fs.readFileSync(path.join(dest, 'SKILL.md'), 'utf8'), /手動修改$/)
  assert.equal(run('--replace').status, 0)
  assert.doesNotMatch(fs.readFileSync(path.join(dest, 'SKILL.md'), 'utf8'), /手動修改/)
  fs.unlinkSync(link)
  fs.mkdirSync(link)
  assert.equal(run('--replace').status, 1)
  assert.deepEqual(fs.readdirSync(path.join(home, '.agents')), ['skills'])
})

const three = count => ({ answers: [4, 2, 1, 3].slice(0, count).map(score => ({ body: `新答案 ${score}`, score, reason: `理由: ${score}` })) })
const tree = () => Object.fromEntries(['cases/dev.yaml', 'answers/S01/1.md', 'answers/S02/1.md', 'answers/S02/2.md', 'answers/S02/3.md'].map(name => [name, fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : null]))
const rewrite = patch => send('POST', '/api/rewrite', { data: { id: 'S01', basis: suite.case('S01').basis, question: '新題目', source: '新背景\n第二行', scope: 'one', ...patch } })

test('改 input 只重寫這一題，共用背景的其他題不變，可以復原', async () => {
  const before = tree(), prompts = []
  ask = async (text, schema) => { prompts.push(text); return three(schema.properties.answers.minItems) }
  assert.equal((await rewrite()).status, 200)
  await rewriter.job.finished
  assert.equal(rewriter.status().state, 'done')
  assert.deepEqual(suite.cases().map(({ question, source }) => [question, source]), [['新題目', '新背景\n第二行'], ['問二', '規格']])
  const { meta, body } = current()
  assert.deepEqual([meta, body], [{ status: 'draft', score: 4, ai_score: 4, reason: '理由: 4' }, '新答案 4\n'])
  assert.equal(JSON.parse(prompts[0].slice(prompts[0].lastIndexOf('\n\n{') + 2)).prompt, '新題目\n\n新背景\n第二行')
  assert.doesNotMatch(prompts[0], /祕密|X99/)
  assert.equal((await send('POST', '/api/rewrite/undo')).status, 200)
  assert.deepEqual(tree(), before)
  assert.equal((await send('POST', '/api/rewrite/undo')).status, 409)
})

test('頁面複製的提示詞，就是重寫時交給 AI 的提示詞', async () => {
  assert.equal(promptOf({ question: '只有題目', source: '' }), '只有題目')
  let sent
  ask = async text => { sent = JSON.parse(text.slice(text.lastIndexOf('\n\n{') + 2)).prompt; return three(1) }
  await rewrite({ question: ' $say-x light \r\n', source: '甲\r\n \t\r\n  乙\n\n' })
  await rewriter.job.finished
  assert.equal(sent, '$say-x light\n\n甲\n\n  乙')
  assert.equal(JSON.parse((await send('GET', '/api/case?id=S01')).text).prompt, sent)
})

test('共用背景的題目一起重寫，背景仍只存一份，新增的檔案復原時會移除', async () => {
  const before = tree()
  ask = async (_, schema) => three(schema.properties.answers.minItems)
  await rewrite({ scope: 'all' })
  await rewriter.job.finished
  assert.deepEqual(suite.cases().map(({ question, source }) => [question, source]), [['新題目', '新背景\n第二行'], ['問二', '新背景\n第二行']])
  assert.equal(tree()['cases/dev.yaml'].match(/新背景/g).length, 1)
  assert.deepEqual([suite.numbers('S02'), suite.check().errors], [[1, 2, 3], []])
  rewriter.undo()
  assert.deepEqual(tree(), before)
})

test('重寫失敗、取消、途中檔案被改，都不會動到檔案', async () => {
  const before = tree()
  for (const reply of [{ answers: [] }, { answers: [{ body: ' ', score: 4, reason: 'x' }] }, { answers: [{ body: 'x', score: 9, reason: 'x' }] }]) {
    ask = async () => reply
    await rewrite()
    await rewriter.job.finished
    assert.equal(rewriter.status().state, 'failed')
    assert.deepEqual(tree(), before)
  }
  ask = (_, __, signal) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('停'))))
  await rewrite()
  assert.equal((await rewrite()).status, 409)
  assert.equal((await send('PUT', '/api/answer', { data: input() })).status, 409)
  await send('POST', '/api/rewrite/cancel')
  await rewriter.job.finished
  assert.equal(rewriter.status().error, 'Cancelled')
  ask = async () => { fs.appendFileSync(file(), '外部修改\n'); return three(1) }
  await rewrite()
  await rewriter.job.finished
  assert.match(rewriter.status().error, /Files changed during/)
  assert.deepEqual(tree(), { ...before, 'answers/S01/1.md': before['answers/S01/1.md'] + '外部修改\n' })
})

test('重寫後又改過就不能復原；過期的題目和空白題目會拒絕', async () => {
  ask = async () => three(1)
  assert.equal((await rewrite({ basis: 'old' })).status, 409)
  assert.equal((await rewrite({ question: ' ' })).status, 422)
  assert.equal((await rewrite({ id: 'X99' })).status, 404)
  await rewrite()
  await rewriter.job.finished
  suite.save('S01', 1, input({ body: '我的修改' }))
  assert.equal(rewriter.status().undo, null)
  assert.throws(() => rewriter.undo(), error => error.code === 409)
  assert.equal(current().body, '我的修改\n')
})

test('定稿過的答案會當成範例，草稿不會', async () => {
  suite.save('S01', 1, input({ status: 'confirmed', reason: '我的標準' }))
  const seen = []
  ask = async text => { seen.push(text); return three(1) }
  await rewrite()
  await rewriter.job.finished
  await rewrite()
  await rewriter.job.finished
  assert.deepEqual(seen.map(text => text.includes('我的標準')), [true, false])
})

test('改寫 dev.yaml 保留註解、分組與別名，背景可以拿掉', () => {
  const text = '# 說明\n- group: a # 註\n  vars: {id: S01, question: 甲, source: &s 長}\n- group: b\n  vars: {id: S02, question: 乙, source: *s}\n- group: b\n  vars: {id: S03, question: 丙, source: *s}\n'
  const next = replaceInputs(text, new Map([['S01', { source: '', question: '是: 否 #1' }]]))
  assert.match(next, /# 說明[\s\S]*# 註/)
  assert.match(next, /&s 長[\s\S]*\*s/)
  assert.equal(next.match(/長/g).length, 1)
  fs.writeFileSync(path.join(dir, 'cases/dev.yaml'), next)
  assert.deepEqual(suite.cases().map(({ question, source, group }) => [question, source, group]), [['是: 否 #1', '', 'a'], ['乙', '長', 'b'], ['丙', '長', 'b']])
})

// 僅使用合成資料，確保轉換不需開啟任何真實驗證集。
const hashes = dir => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => { const name = path.join(entry.parentPath, entry.name); return [path.relative(dir, name), fs.readFileSync(name, 'base64')] }).sort()
const copyScoreX = () => {
  const dir = path.join(root, 'benchmarks/score-x')
  const put = (name, value) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value))
  }
  const records = { 'luna-V1-generate': { body: 'HIDDEN_RECORD' } }
  for (const id of ['C1', 'E1', 'P1', 'Q1']) {
    put(`plan/dev/${id}.json`, { local_id: id, category: '類別', question: '問題 ' + id, text: '素材 ' + id })
    put(`first/dev/${id}-generate.json`, { body: '初稿 ' + id })
    for (const key of ['luna', 'flash']) records[`${key}-${id}-generate`] = { body: key + id }
  }
  put('plan/validation/V1.json', { question: 'HIDDEN_QUESTION', text: 'HIDDEN_SOURCE' })
  put('cross-model/records.json', records)
  return dir
}

test('score-x 轉換後逐字相同，不含驗證題，原始檔案不變', () => {
  const SCORE_X = copyScoreX()
  const before = hashes(path.join(root, 'benchmarks/score-x'))
  assert.deepEqual(list(root), ['demo', 'score-x'])
  assert.deepEqual(convert(root, 'score-x').added.sort(), ['C1', 'E1', 'P1', 'Q1'])
  const review = new Suite(root, 'score-x-review'), json = name => JSON.parse(fs.readFileSync(path.join(SCORE_X, name), 'utf8')), records = json('cross-model/records.json')
  assert.equal(review.cases().length, 4)
  for (const item of review.cases()) {
    const original = json(`plan/dev/${item.id}.json`)
    assert.deepEqual([item.question, item.source, item.description], [original.question, original.text, original.category])
    assert.deepEqual(review.answers(item).map(({ body }) => body.trimEnd()), [json(`first/dev/${item.id}-generate.json`), records[`luna-${item.id}-generate`], records[`flash-${item.id}-generate`]].map(({ body }) => body.trimEnd()))
  }
  assert.deepEqual([review.check().errors, review.check().total], [[], 12])
  const hidden = json('plan/validation/V1.json'), all = JSON.stringify(hashes(path.join(root, 'benchmarks/score-x-review')).map(([, text]) => Buffer.from(text, 'base64').toString()))
  assert.ok(!all.includes('HIDDEN_RECORD') && !all.includes(hidden.question.slice(0, 40)) && !all.includes(hidden.text.slice(0, 20)))
  assert.deepEqual(hashes(path.join(root, 'benchmarks/score-x')), before)
})

test('再次轉換只補新的，不覆寫已評內容，原始內容改過會提醒', () => {
  const source = [{ id: 'A1', question: '甲', source: '共用\n背景', answers: ['一', '二'] }]
  const adapters = [{ name: 'fake', detect: files => files.has('fake.json'), read: files => files.json('fake.json') }]
  const put = () => { fs.mkdirSync(path.join(root, 'benchmarks/other'), { recursive: true }); fs.writeFileSync(path.join(root, 'benchmarks/other/fake.json'), JSON.stringify(source)) }
  put()
  convert(root, 'other', adapters)
  const review = new Suite(root, 'other-review'), item = review.case('A1'), first = review.answers(item)[0]
  review.save('A1', 1, { hash: first.hash, basis: item.basis, rules: item.rules, status: 'confirmed', score: 4, reason: '好', body: '我改過' })
  assert.deepEqual(convert(root, 'other', adapters), { suite: 'other-review', added: [], changed: [] })
  source[0].answers[0] = '原始改了'
  source[0].answers.push('三')
  source.push({ id: 'A2', question: '乙', source: '共用\n背景', answers: [] })
  put()
  assert.deepEqual(convert(root, 'other', adapters), { suite: 'other-review', added: ['A1', 'A2'], changed: ['A1'] })
  assert.deepEqual(review.answers(item).map(({ body }) => body), ['我改過\n', '二\n', '三\n'])
  assert.deepEqual(convert(root, 'other', adapters).changed, ['A1'])
  assert.equal(review.read('cases/dev.yaml').match(/背景/g).length, 1)
})

test('看不懂的格式、讀不出來、同名題組：說明原因，不留半成品', () => {
  const adapters = [{ name: 'bad', detect: files => files.has('bad'), read: files => files.text('../demo/cases/dev.yaml') }]
  for (const name of ['none', 'broken', 'taken', 'taken-review']) fs.mkdirSync(path.join(root, 'benchmarks', name))
  fs.writeFileSync(path.join(root, 'benchmarks/broken/bad'), '')
  fs.writeFileSync(path.join(root, 'benchmarks/taken/ok'), '')
  assert.throws(() => convert(root, 'none', adapters), /看不懂 benchmarks\/none/)
  assert.throws(() => convert(root, 'broken', adapters), /讀不出來/)
  assert.throws(() => convert(root, 'taken', [{ name: 'ok', detect: () => true, read: () => [{ id: 'A1', question: 'q', source: '', answers: ['x'] }] }]))
  assert.throws(() => convert(root, 'broken', [{ name: 'ok', detect: () => true, read: () => [{ id: 'bad id', question: 'q', source: '', answers: ['x'] }] }]), /題號/)
  assert.deepEqual(fs.readdirSync(path.join(root, 'benchmarks')).sort(), ['broken', 'demo', 'none', 'taken', 'taken-review'])
  assert.ok(ADAPTERS.every(({ name, detect, read }) => name && detect && read))
})

test('草稿可以先存一半，定稿才要求分數和理由', () => {
  fs.writeFileSync(file(), '---\nstatus: draft\n---\n答案\n')
  assert.deepEqual([current().problems, suite.check().errors], [[], []])
  const half = patch => input({ score: undefined, reason: '', body: '答案\n', ...patch })
  suite.save('S01', 1, half())
  assert.equal(fs.readFileSync(file(), 'utf8'), '---\nstatus: draft\n---\n答案\n')
  assert.throws(() => suite.save('S01', 1, half({ status: 'confirmed' })), /not scored.*reason is empty/)
  suite.save('S01', 1, half({ score: 3 }))
  assert.throws(() => suite.save('S01', 1, half({ score: 3, status: 'confirmed' })), /reason is empty/)
  assert.equal(suite.save('S01', 1, half({ score: 3, reason: '好', status: 'confirmed' })).meta.status, 'confirmed')
})

test('依內容選擇顯示方式，任何一種都不輸出原始 HTML', () => {
  const md = configure(new MarkdownIt({ html: false, linkify: false })), evil = '<img src=x onerror=alert(1)>'
  const show = body => { const { name, html } = rendererFor(body); return [name, html(body, md)] }
  const cases = { json: [JSON.stringify({ [evil]: [evil, null, 1, {}] }), '```json\n{"a": "' + evil + '"}\n```'], text: ['├─ ' + evil, evil], markdown: ['# 標題\n\n' + evil, '{ 不是 JSON\n\n- ' + evil, '```mermaid\n' + evil + '\n```', '- ![' + evil + '](x)'] }
  for (const [name, bodies] of Object.entries(cases)) for (const body of bodies) {
    const [kind, html] = show(body)
    assert.equal(kind, name, body)
    assert.doesNotMatch(html, /<img/)
    assert.match(html, /&lt;img/)
  }
})

// 專案模式：一個服務管多個題組。
const second = () => {
  const other = path.join(root, 'benchmarks/other')
  fs.mkdirSync(path.join(other, 'cases'), { recursive: true })
  fs.mkdirSync(path.join(other, 'answers/S01'), { recursive: true })
  fs.writeFileSync(path.join(other, 'cases/dev.yaml'), '- vars: {id: S01, question: 另一題}\n')
  fs.writeFileSync(path.join(other, 'answers/S01/1.md'), formatAnswer(DRAFT, '另一份\n'))
  return other
}
const project = async options => {
  await new Promise(done => server.close(done))
  ;({ server, token, rewriter } = createServer(library(root), { ask: (...args) => ask(...args), backups: name => path.join(root, 'backups-' + name), ...options }))
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  port = server.address().port
}
const json = async (...args) => JSON.parse((await send(...args)).text)

test('多個題組有相同題號時，讀取、保存與重寫都不會混到', async () => {
  const other = second(), untouched = path.join(other, 'answers/S01/1.md')
  await project()
  assert.deepEqual((await json('GET', '/api/suites')).map(({ suite, cases }) => [suite, cases.map(({ id, question }) => [id, question])]),
    [['demo', [['S01', '問'], ['S02', '問二']]], ['other', [['S01', '另一題']]]])
  assert.equal((await json('GET', '/api/case?id=S01&suite=other')).answers[0].body, '另一份\n')
  const before = fs.readFileSync(untouched, 'utf8')
  assert.equal((await send('PUT', '/api/answer?suite=demo', { data: input() })).status, 200)
  assert.equal(current().meta.score, 2)
  assert.equal(fs.readFileSync(untouched, 'utf8'), before)

  const mine = fs.readFileSync(file(), 'utf8'), basis = new Suite(root, 'other').case('S01').basis
  ask = async () => three(1)
  assert.equal((await send('POST', '/api/rewrite?suite=other', { data: { id: 'S01', basis, question: '換題', source: '', scope: 'one' } })).status, 200)
  for (let i = 0; i < 100 && (await json('GET', '/api/rewrite?suite=other')).state === 'running'; i++) await new Promise(done => setTimeout(done, 20))
  assert.equal((await json('GET', '/api/rewrite?suite=other')).state, 'done')
  assert.equal((await json('GET', '/api/rewrite?suite=demo')).state, 'idle')
  assert.equal(new Suite(root, 'other').case('S01').question, '換題')
  assert.equal(fs.readFileSync(file(), 'utf8'), mine)
  assert.ok(fs.existsSync(path.join(root, 'backups-other')) && !fs.existsSync(path.join(root, 'backups-demo')))
})

test('題組名稱無效會拒絕；一個題組壞掉不影響其他；沒有答案的不列出', async () => {
  const other = second()
  fs.mkdirSync(path.join(root, 'benchmarks/empty/cases'), { recursive: true })
  fs.writeFileSync(path.join(root, 'benchmarks/empty/cases/dev.yaml'), '[]')
  fs.writeFileSync(path.join(other, 'cases/dev.yaml'), '不是清單')
  fs.symlinkSync(dir, path.join(root, 'benchmarks/linked'))
  await project()
  const list = await json('GET', '/api/suites')
  assert.deepEqual(list.map(({ suite, error }) => [suite, Boolean(error)]), [['demo', false], ['other', true]])
  assert.equal((await send('GET', '/api/suite?suite=demo')).status, 200)
  for (const name of ['..', '../demo', '%2e%2e%2fdemo', 'linked', 'nope', '']) assert.ok((await send('GET', '/api/suite?suite=' + name)).status >= 400, name)
  assert.ok((await send('GET', '/api/suite')).status >= 400)
  assert.equal((await send('GET', '/api/suites', { headers: { 'X-Token': 'x' } })).status, 403)
})

test('定稿後可以重評再定稿；改評分標準會列入 Re-check', async () => {
  await project()
  const put = patch => send('PUT', '/api/answer?suite=demo', { data: { ...input(), rules: suite.case('S01').rules, ...patch } })
  const counts = async () => overview(await json('GET', '/api/suites')).sections[0].counts
  assert.equal((await put({ status: 'confirmed', score: 4 })).status, 200)
  assert.deepEqual(await counts(), { all: 2, todo: 1, recheck: 0 })
  assert.equal((await put({ score: 1, reason: '標準改了' })).status, 200)
  assert.equal((await put({ status: 'confirmed', score: 1, reason: '標準改了' })).status, 200)
  assert.deepEqual([current().meta.status, current().meta.score, current().stale], ['confirmed', 1, false])
  fs.writeFileSync(path.join(dir, 'rubric.md'), '新標準')
  assert.deepEqual(await counts(), { all: 2, todo: 2, recheck: 1 })
})

test('列表：未保存優先顯示，全部定稿後找到下一個題組', () => {
  const done = { n: 1, status: 'confirmed' }, draft = { n: 1, status: 'draft' }
  const list = [{ suite: 'a', cases: [{ id: 'L1', question: 'x', answers: [draft] }] }, { suite: 'b', cases: [{ id: 'L1', question: 'y', answers: [done] }] }, { suite: 'c', error: '壞了' }]
  assert.deepEqual([overview(list).done, overview(list).total], [1, 2])
  assert.deepEqual(nextSuite(overview(list), 'b'), { suite: 'a', id: 'L1' })
  assert.deepEqual([['done', 4], ['stale', 4], ['dirty', 4], ['', 4]].map(([state, score]) => [cell(state, score, false), cell(state, score, true)]), [['4', '✓'], ['4 ↻', '↻'], ['●', '●'], ['–', '–']])
  assert.equal(nextSuite(overview(list), 'a'), undefined)
  const view = overview(list, (suite, id) => suite === 'b' && id === 'L1')
  assert.deepEqual(view.sections.map(({ rows }) => rows.map(({ states }) => states)), [[['']], [['dirty']], []])
})

test('沒有備份位置時停用重寫，其他功能照常', async () => {
  await project({ backups: undefined })
  assert.equal((await json('GET', '/api/suite?suite=demo')).rewrite, false)
  const before = tree(), { status, text } = await send('POST', '/api/rewrite?suite=demo', { data: { id: 'S01', basis: suite.case('S01').basis, question: '新', source: '', scope: 'one' } })
  assert.equal(status, 409)
  assert.match(text, /Git is not available/)
  assert.deepEqual(tree(), before)
  assert.equal((await send('PUT', '/api/answer?suite=demo', { data: input() })).status, 200)
})

test('open.sh：git 壞掉時仍能開啟、保存、重開；git 恢復後換成新服務', async () => {
  const script = fileURLToPath(new URL('../scripts/open.sh', import.meta.url))
  const run = (...args) => spawnSync('/bin/sh', [script, ...args], { cwd: dir, encoding: 'utf8', timeout: 15000, env: { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: root } })
  const parse = ({ stdout, stderr }) => { const found = /(http:\S+)\/#(\w+)(\S*)/.exec(stdout); assert.ok(found, stderr); return found.slice(1) }
  const api = (base, key, method, url, data) => fetch(base + url, { method, headers: { Origin: base, 'X-Token': key, 'Content-Type': 'application/json' }, body: data && JSON.stringify(data) })
  fs.writeFileSync(path.join(root, '.git'), 'gitdir: /nonexistent/skill-x\n')
  const first = run(), [base, key, at] = parse(first)
  try {
    assert.match(first.stderr, /讀不到這個專案的 git 資料/)
    assert.equal(at, '')
    assert.equal((await api(base, key, 'PUT', '/api/answer?suite=demo', input())).status, 200)
    assert.equal(current().meta.score, 2)
    assert.deepEqual(parse(run('demo')), [base, key, '/demo'])
    fs.rmSync(path.join(root, '.git'))
    spawnSync('git', ['init', '-q', root])
    const healed = run(), next = parse(healed)
    assert.equal(healed.stderr, '')
    assert.notEqual(next[1], key)
    assert.equal((await (await api(next[0], next[1], 'GET', '/api/suite?suite=demo')).json()).rewrite, true)
    assert.equal((await api(next[0], next[1], 'POST', '/api/stop')).status, 200)
  } finally { await api(base, key, 'POST', '/api/stop').catch(() => {}) }
})
