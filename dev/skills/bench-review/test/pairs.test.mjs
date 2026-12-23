import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, test } from 'node:test'
import { createPairServer, readRecord, Round } from '../scripts/pairs.mjs'
import { sameFeedback, tidyFeedback } from '../ui/pair-terms.js'

// 版本與模型用不會自然出現的字，才能在所有回應裡搜尋是否外洩。
const SECRETS = ['verold', 'vernew', '原始甲版', '候選乙版', 'modelxx', 'modelyy']
let root, dir, round, server, token, port

const write = (count, id = 'demo') => {
  fs.mkdirSync(path.join(dir, 'answers'), { recursive: true })
  const pairs = Array.from({ length: count }, (_, i) => {
    const name = 'Q' + (i + 1)
    for (const version of ['verold', 'vernew']) fs.writeFileSync(path.join(dir, `answers/${name}-${version}.md`), `  ${name} 的內容 ${version === 'verold' ? '甲' : '乙'}\r\n\n尾端空白  \n\n`)
    return { id: name, mode: 'light', title: '標題' + name, question: '題目' + name, source: '背景' + name,
      answers: { verold: { file: `answers/${name}-verold.md`, model: 'modelxx' }, vernew: { file: `answers/${name}-vernew.md`, model: 'modelyy' } } }
  })
  fs.writeFileSync(path.join(dir, 'batch.json'), JSON.stringify({ format: 1, id, title: '批次', versions: { verold: '原始甲版', vernew: '候選乙版' }, pairs }))
}
const change = edit => { const file = path.join(dir, 'batch.json'), batch = JSON.parse(fs.readFileSync(file, 'utf8')); edit(batch); fs.writeFileSync(file, JSON.stringify(batch)) }
const record = () => JSON.parse(fs.readFileSync(round.file, 'utf8'))
const serve = async () => {
  server?.close()
  round = new Round(dir).start()
  ;({ server, token } = createPairServer(round))
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  port = server.address().port
}
const send = (method, url, data, headers = {}) => new Promise((resolve, reject) => {
  const all = { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}`, 'X-Token': token, 'Content-Type': 'application/json', ...headers }
  const request = http.request({ host: '127.0.0.1', port, method, path: url, headers: Object.fromEntries(Object.entries(all).filter(([, value]) => value !== null)) }, response => {
    let text = ''
    response.setEncoding('utf8').on('data', chunk => { text += chunk }).on('end', () => resolve({ status: response.statusCode, text, headers: response.headers, get data() { return JSON.parse(text) } }))
  }).on('error', reject)
  request.end(data && JSON.stringify(data))
})
const vote = (id, choice, rev = 0, feedback) => send('PUT', '/api/vote', { round: round.round, id, choice, rev, feedback })

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pairs-')))
  dir = path.join(root, '有 空格')
  write(3)
  await serve()
})
afterEach(() => { server.close(); server = undefined; fs.rmSync(root, { recursive: true, force: true }) })

test('揭曉前，所有回應、錯誤和靜態檔都不含版本、模型或檔案位置', async t => {
  t.mock.method(console, 'error', () => {})
  const seen = []
  const get = async (...args) => { const got = await send(...args); seen.push(got.text + JSON.stringify(got.headers)); return got }
  for (const url of ['/', '/pairs.js', '/pairs.css', '/pair-terms.js', '/page.js', '/api/pairs', '/api/pair?id=Q1', '/api/pair?id=none', '/batch.json', '/votes/demo.json', '/answers/Q1-verold.md']) await get('GET', url)
  await get('PUT', '/api/vote', { round: round.round, id: 'Q1', choice: 'A', rev: 0 })
  await get('PUT', '/api/vote', { round: round.round, id: 'Q1', choice: 'B', rev: 0 })
  await get('PUT', '/api/vote', { round: round.round, id: 'Q1', choice: 'verold?', rev: 0 })
  fs.rmSync(path.join(dir, 'answers/Q2-verold.md'))
  const broken = await get('GET', '/api/pairs')
  assert.equal(broken.status, 409)
  assert.match(broken.data.error, /停止收票/)
  for (const text of seen) for (const secret of [...SECRETS, dir]) assert.ok(!text.includes(secret), secret + '：' + text.slice(0, 200))
})

test('原答逐字送出，A/B 與紀錄一致，重開不重抽', async () => {
  const { items } = record(), before = fs.readFileSync(round.file, 'utf8')
  for (let i = 0; i < 3; i++) {
    await serve()
    for (const id of ['Q1', 'Q2', 'Q3']) {
      const { answers } = (await send('GET', '/api/pair?id=' + id)).data
      for (const side of ['A', 'B']) assert.equal(answers[side], fs.readFileSync(path.join(dir, `answers/${id}-${items[id][side].version}.md`), 'utf8'))
    }
  }
  assert.equal(fs.readFileSync(round.file, 'utf8'), before)
  // 兩種順序都會抽到。
  write(40, 'many')
  const first = new Set(Object.values(JSON.parse(fs.readFileSync(new Round(dir).start().file, 'utf8')).items).map(item => item.A.version))
  assert.equal(first.size, 2)
})

test('四種選項分開記錄與統計，評語可空白，全部送出才揭曉並鎖定', async () => {
  write(5, 'five')
  await serve()
  const { items } = record()
  const plan = [['Q1', 'A'], ['Q2', 'B'], ['Q3', 'tie'], ['Q4', 'neither']]
  for (const [id, choice] of plan) {
    const { status, data } = await vote(id, choice)
    assert.equal(status, 200)
    assert.equal(data.result, null)
    assert.deepEqual(data.votes[id], { choice, feedback: {}, rev: 1 })
  }
  const { data } = await vote('Q5', 'tie', 0, { A: { tags: ['incorrect', 'too-long'], comment: '  太長 ' }, B: { tags: [], comment: ' ' }, overall: { comment: '整題評語' } })
  const kept = { A: { tags: ['too-long', 'incorrect'], comment: '太長' }, overall: { comment: '整題評語' } }
  assert.deepEqual(data.votes.Q5.feedback, kept)
  const want = { 原始甲版: 0, 候選乙版: 0 }
  want[items.Q1.A.name]++
  want[items.Q2.B.name]++
  assert.deepEqual(Object.fromEntries(data.result.totals.map(({ name, votes }) => [name, votes])), want)
  assert.deepEqual([data.result.tie, data.result.neither], [2, 1])
  assert.deepEqual(data.result.sides.Q1.A, { name: items.Q1.A.name, model: items.Q1.A.model })
  const locked = await vote('Q1', 'B', 1)
  assert.equal(locked.status, 409)
  assert.match(locked.data.error, /已經揭曉/)
  const saved = record()
  assert.deepEqual([saved.votes.Q1.choice, saved.rev, saved.history.length, saved.revealed], ['A', 5, 5, saved.votes.Q5.at])
  await serve()
  assert.deepEqual((await send('GET', '/api/pairs')).data.result, data.result)
})

test('可以改選並保留每次紀錄；過期的寫入不蓋掉新票；重送同一內容不重複記錄', async () => {
  await vote('Q1', 'A', 0, { overall: { comment: '初版' } })
  assert.equal((await vote('Q1', 'neither', 1, { overall: { comment: '改過' } })).status, 200)
  const stale = await vote('Q1', 'B', 1)
  assert.deepEqual([stale.status, stale.data.conflict, stale.data.votes.Q1.choice], [409, true, 'neither'])
  // 已存到但沒收到回應，網頁會帶著舊的 rev 再送一次。
  assert.equal((await vote('Q1', 'neither', 1, { overall: { comment: '改過 ' } })).status, 200)
  assert.deepEqual(record().history.map(({ id, choice, rev }) => [id, choice, rev]), [['Q1', 'A', 1], ['Q1', 'neither', 2]])
  // 不同題互不影響。
  assert.equal((await vote('Q2', 'tie')).status, 200)
  // 最後一票的回應遺失時，重送仍得到結果。
  await vote('Q3', 'A')
  const again = await vote('Q3', 'A')
  assert.ok(again.status === 200 && again.data.result)
  assert.deepEqual(fs.readdirSync(path.join(dir, 'votes')), ['demo.json'])
})

test('題目、背景、答案、版本或模型改過就拒絕，舊紀錄不變；換 id 才開新的一輪', async () => {
  await vote('Q1', 'A')
  const old = fs.readFileSync(round.file, 'utf8'), manifest = fs.readFileSync(path.join(dir, 'batch.json'), 'utf8')
  const answer = path.join(dir, 'answers/Q3-verold.md'), body = fs.readFileSync(answer)
  const refused = async () => {
    assert.equal((await vote('Q2', 'B')).status, 409)
    assert.throws(() => new Round(dir).start(), /舊票不能沿用/)
    assert.equal(fs.readFileSync(round.file, 'utf8'), old)
  }
  for (const edit of [b => { b.pairs[0].question += '？' }, b => { b.pairs[0].source = '' }, b => { b.pairs.pop() }, b => { b.versions.verold = '別名' }, b => { b.pairs[1].answers.verold.model = 'z' }]) {
    change(edit)
    await refused()
    fs.writeFileSync(path.join(dir, 'batch.json'), manifest)
  }
  fs.appendFileSync(answer, ' ')
  await refused()
  change(batch => { batch.id = 'demo-2' })
  assert.deepEqual(new Round(dir).start().state().votes, {})
  assert.equal(fs.readFileSync(round.file, 'utf8'), old)
  fs.writeFileSync(answer, body)
  fs.writeFileSync(path.join(dir, 'batch.json'), manifest)
  assert.equal((await vote('Q2', 'B')).status, 200)
})

test('紀錄中途不見時停止收票，不會悄悄重抽', async t => {
  t.mock.method(console, 'error', () => {})
  fs.rmSync(round.file)
  assert.equal((await vote('Q1', 'A')).status, 409)
  assert.equal(fs.existsSync(round.file), false)
  const stale = round.round
  await serve()
  assert.equal((await send('PUT', '/api/vote', { round: stale, id: 'Q1', choice: 'A', rev: 0 })).status, 409)
})

test('寫入失敗不會留下半份紀錄，也不會記成已選', async t => {
  t.mock.method(console, 'error', () => {})
  const before = fs.readFileSync(round.file, 'utf8'), votes = path.dirname(round.file)
  fs.chmodSync(votes, 0o500)
  try { assert.equal((await vote('Q1', 'A')).status, 500) } finally { fs.chmodSync(votes, 0o700) }
  assert.equal(fs.readFileSync(round.file, 'utf8'), before)
  fs.writeFileSync(round.file + '.lock', '')
  assert.equal((await vote('Q1', 'A')).status, 503)
  fs.utimesSync(round.file + '.lock', 1, 1)
  assert.equal((await vote('Q1', 'A')).status, 200)
  assert.deepEqual(fs.readdirSync(votes), ['demo.json'])
})

test('沒有憑證、來源不符、格式不正確都拒絕', async () => {
  const good = { round: round.round, id: 'Q1', choice: 'A', rev: 0 }
  assert.equal((await send('GET', '/api/pairs', undefined, { 'X-Token': 'x' })).status, 403)
  for (const headers of [{ 'X-Token': null }, { Origin: 'http://evil.example' }, { Origin: null }, { Host: 'evil.example' }]) assert.equal((await send('PUT', '/api/vote', good, headers)).status, 403)
  for (const patch of [{ choice: 'C' }, { choice: 'toString' }, { choice: undefined }, { feedback: [] }, { feedback: { C: {} } }, { feedback: { A: { tags: ['亂寫'] } } }, { feedback: { A: { tags: 'too-long' } } }, { feedback: { A: { comment: 1 } } }]) assert.equal((await send('PUT', '/api/vote', { ...good, ...patch })).status, 422, JSON.stringify(patch))
  assert.equal((await send('PUT', '/api/vote', { ...good, id: '__proto__' })).status, 404)
  assert.equal(record().rev, 0)
})

test('批次格式錯誤會說明原因；答案不能在批次目錄外', () => {
  const manifest = fs.readFileSync(path.join(dir, 'batch.json'), 'utf8')
  fs.writeFileSync(path.join(root, 'out.md'), '外面')
  fs.symlinkSync(path.join(root, 'out.md'), path.join(dir, 'answers/link.md'))
  for (const [edit, reason] of [
    [b => { b.format = 2 }, /format/], [b => { b.id = '../x' }, /id/], [b => { b.pairs = [] }, /pairs/], [b => { b.pairs[1].id = 'Q1' }, /重複/],
    [b => { delete b.pairs[0].question }, /question/], [b => { delete b.pairs[0].answers.verold }, /兩個/], [b => { b.pairs[0].answers.verold.model = '' }, /model/],
    [b => { b.pairs[0].answers.verold.file = '../out.md' }, /不在批次目錄內/], [b => { b.pairs[0].answers.verold.file = 'answers/link.md' }, /不在批次目錄內/], [b => { b.pairs[0].answers.verold.file = 'none.md' }, /找不到/],
  ]) {
    change(edit)
    assert.throws(() => new Round(dir), reason)
    fs.writeFileSync(path.join(dir, 'batch.json'), manifest)
  }
})

test('舊版三選項紀錄可以讀，原檔不變，也不能拿來接著投票', () => {
  const file = path.join(root, 'choices.json')
  const old = { basis: 'b', rev: 3, votes: { X: 'A', Y: 'tie' }, history: [{ id: 'X', choice: 'B', at: 't1' }, { id: 'X', choice: 'A', at: 't2' }, { id: 'Y', choice: 'tie', at: 't3' }],
    result: { rows: [{ id: 'X', a: '甲', b: '乙', model: 'm' }, { id: 'Y', a: '乙', b: '甲', model: 'm' }] } }
  fs.writeFileSync(file, JSON.stringify(old))
  const read = readRecord(file)
  assert.deepEqual([read.legacy, read.revealed, read.votes.X, read.items.X.A], [true, 't3', { choice: 'A', feedback: {}, at: 't2', rev: 2 }, { version: '甲', name: '甲', model: 'm' }])
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), old)
  const { result, ...open } = old
  fs.writeFileSync(file, JSON.stringify(open))
  assert.deepEqual([readRecord(file).revealed, readRecord(file).items], [null, {}])
  fs.copyFileSync(file, round.file)
  assert.throws(() => new Round(dir).start(), /不屬於這一批/)
  fs.writeFileSync(file, JSON.stringify({ votes: { X: 'neither' } }))
  assert.throws(() => readRecord(file), /不支援/)
})

test('評語只留有內容的部分', () => {
  assert.deepEqual(tidyFeedback({ A: { tags: [], comment: ' \n' }, B: {} }), {})
  assert.ok(sameFeedback(undefined, { overall: { comment: ' ' } }))
  assert.ok(!sameFeedback({ A: { tags: ['too-long'] } }, { B: { tags: ['too-long'] } }))
})

test('open.sh --pairs：啟動、檢查、重開沿用同一服務；範例可用；資料改過會說明原因', async () => {
  const script = fileURLToPath(new URL('../scripts/open.sh', import.meta.url)), reader = fileURLToPath(new URL('../scripts/pairs.mjs', import.meta.url))
  const env = { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: root }
  const run = (...args) => spawnSync('/bin/sh', [script, ...args], { cwd: root, encoding: 'utf8', timeout: 15000, env })
  const demo = path.join(root, 'demo 範例')
  fs.cpSync(fileURLToPath(new URL('../examples/pairs', import.meta.url)), demo, { recursive: true })
  assert.match(run('--pairs', demo, '--check').stdout, /3 題，尚未開始/)
  assert.equal(fs.existsSync(path.join(demo, 'votes')), false)
  const parse = ({ stdout, stderr }) => { const found = /(http:\S+)\/#(\w+)\n/.exec(stdout); assert.ok(found, stderr); return found.slice(1) }
  const [base, key] = parse(run('--pairs', demo)), headers = { Origin: base, 'X-Token': key, 'Content-Type': 'application/json' }
  try {
    assert.deepEqual(parse(run('--pairs', demo + '/')), [base, key])
    const { round, cases } = await (await fetch(base + '/api/pairs', { headers })).json()
    assert.equal(cases.length, 3)
    assert.equal((await fetch(base + '/api/vote', { method: 'PUT', headers, body: JSON.stringify({ round, id: 'P1', choice: 'A', rev: 0 }) })).status, 200)
    assert.match(run('--pairs', demo, '--check').stdout, /已選 1 題/)
    const shown = spawnSync(process.execPath, [reader, path.join(demo, 'votes/example-1.json'), '--read'], { encoding: 'utf8' }).stdout
    assert.deepEqual(JSON.parse(shown), { batch: 'example-1', revealed: null, voted: 1, total: 3 })
    fs.appendFileSync(path.join(demo, 'answers/P1-old.md'), '改')
    const refused = run('--pairs', demo)
    assert.equal(refused.status, 1)
    assert.match(refused.stderr, /舊票不能沿用/)
  } finally { await fetch(base + '/api/stop', { method: 'POST', headers }).catch(() => {}) }
  for (const args of [['--pairs'], ['--pairs', demo, '--ready'], ['--pairs', root]]) assert.equal(run(...args).status, 1)
})
