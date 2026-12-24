import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { safeStorage, Store } from '../ui/store.js'

// 假的檔案與服務。每個請求都要手動放行，才能控制回應順序。
let disk, memory, queue, broken
const tick = () => new Promise(done => setImmediate(done))
const answer = (id, n) => { const { hash, body, ...meta } = disk[id][n - 1]; return { n, hash, body, meta, stale: false, problems: [] } }
const storage = () => safeStorage(() => {
  if (broken === 'read') throw new Error('denied')
  return new Proxy(memory, { get: (_, name) => ({
    getItem: key => memory[key] ?? null,
    setItem: (key, value) => { if (broken === 'full') throw new Error('quota'); memory[key] = value },
    removeItem: key => { delete memory[key] },
  })[name] })
})
function handle(method, url, data) {
  if (method === 'GET') { const id = url.split('=')[1]; return { id, basis: 'b', answers: [1, 2, 3].map(n => answer(id, n)) } }
  const old = disk[data.id][data.n - 1]
  if (old.hash !== data.hash) throw Object.assign(new Error('衝突'), { data: { current: answer(data.id, data.n) } })
  disk[data.id][data.n - 1] = { body: data.body, status: data.status, score: data.score, reason: data.reason.trim(), ...(data.status === 'confirmed' && { basis: data.basis }), hash: old.hash + '+' }
  return answer(data.id, data.n)
}
// 服務在收到請求時就讀寫檔案，之後才回應。
const call = (method, url, data) => new Promise((resolve, reject) => {
  let result, error
  try { result = handle(method, url, data) } catch (caught) { error = Object.assign(caught, { status: 409 }) }
  queue.push({ method, url, data, ok: () => error ? reject(error) : resolve(result), fail: () => reject(new Error('斷線')) })
})
async function release(index = 0, how = 'ok') { const [item] = queue.splice(index, 1); item[how](); await tick(); return item }
async function page(id = 'S01') {
  const store = new Store({ call, storage: storage() })
  store.suite = { suite: 'demo', cases: ['S01', 'S02', 'S03'].map(id => ({ id, answers: [1, 2, 3].map(n => ({ n, status: disk[id][n - 1].status })) })) }
  store.restore()
  const loading = store.load(id)
  await release()
  await loading
  return store
}
beforeEach(() => {
  memory = {}; queue = []; broken = null
  disk = Object.fromEntries(['S01', 'S02', 'S03'].map(id => [id, [1, 2, 3].map(() => ({ body: 'A', status: 'draft', score: 3, reason: 'r', hash: 'h' }))]))
})

test('舊暫存缺 score 與未評 null 等價，不留下假修改', async () => {
  disk.S01[0].score = null
  memory['edit/demo/S01/1'] = JSON.stringify({ value: { body: 'A', reason: 'r' }, base: 'h' })
  const store = await page()
  assert.equal(store.edits.size, 0)
  assert.deepEqual(memory, {})
})

test('一個分頁保存或放棄，不會刪掉另一個分頁的暫存', async () => {
  const one = await page(), two = await page()
  one.change(1, { body: 'B' }); two.change(1, { body: 'C' })
  const saving = one.save(1, 'draft'); await release(); await saving
  assert.equal((await page()).values(1).body, 'C')
  one.change(1, { body: 'D' }); one.discardAll()
  const again = await page()
  assert.equal(again.values(1).body, 'C')
  assert.equal(again.edits.get('S01/1').base, 'h')
})

test('兩個分頁恢復同一份暫存後各自修改，兩版都留著', async () => {
  (await page()).change(1, { body: 'B' })
  const one = await page(), two = await page()
  one.change(1, { body: 'B1' }); two.change(1, { body: 'B2' }); one.change(1, { body: 'B11' })
  assert.deepEqual(Object.values(memory).map(text => JSON.parse(text).value.body).sort(), ['B11', 'B2'])
  const fresh = new Store({ call, storage: storage() })
  fresh.suite = one.suite
  assert.deepEqual(fresh.restore(), { found: 1, extra: 1 })
})

test('保存途中改回原樣，仍保留為新的修改', async () => {
  const store = await page()
  store.change(1, { body: 'B' })
  const saving = store.save(1, 'draft')
  store.change(1, { body: 'A' })
  await release(); await saving
  assert.equal(disk.S01[0].body, 'B')
  assert.equal(store.values(1).body, 'A')
  assert.equal(store.edits.get('S01/1').base, 'h+')
  const next = store.save(1, 'draft'); await release(); assert.equal(await next, 'saved')
  assert.equal(disk.S01[0].body, 'A')
})

test('保存只需一個請求；完成後立刻以新版本為基準', async () => {
  const store = await page()
  store.change(1, { body: 'B' })
  const saving = store.save(1, 'draft'); await release(); await saving
  assert.equal(queue.length, 0)
  store.change(1, { score: 1 })
  assert.deepEqual(store.values(1), { body: 'B', score: 1, reason: 'r' })
  assert.equal(store.edits.get('S01/1').base, 'h+')
})

test('保存斷線時保留修改與暫存', async () => {
  const store = await page()
  store.change(1, { body: 'B' })
  const saving = store.save(1, 'draft'); await release(0, 'fail')
  assert.equal(await saving, 'failed')
  assert.equal(store.values(1).body, 'B')
  assert.equal(Object.keys(memory).length, 1)
})

test('保存中再按不會重送，也不會寫入沒要求保存的內容', async () => {
  const store = await page()
  store.change(1, { body: 'B' })
  const saving = store.save(1, 'draft')
  store.change(1, { body: 'C' })
  assert.equal(await store.save(1, 'draft'), 'busy')
  store.change(1, { body: 'D' })
  await release()
  assert.equal(await saving, 'saved')
  assert.deepEqual([queue.length, disk.S01[0].body, store.values(1).body, store.edits.get('S01/1').base], [0, 'B', 'D', 'h+'])
})

test('恢復後的分頁保存、放棄或改寫，原分頁仍保有自己的版本', async () => {
  for (const act of [
    async two => { two.change(1, { body: 'C' }); const saving = two.save(1, 'draft'); await release(); await saving },
    async two => two.discardAll(),
    async two => { two.change(1, { body: 'C' }); two.change(1, { body: 'A' }) },
  ]) {
    memory = {}
    disk.S01[0] = { ...disk.S01[0], body: 'A', hash: 'h' }
    const one = await page()
    one.change(1, { body: 'B' })
    await act(await page())
    assert.equal(one.allStored(), true) // storage 事件與離頁前都會呼叫
    assert.ok(Object.values(memory).some(text => JSON.parse(text).value.body === 'B'))
  }
})

test('已寫入但沒收到回應時，改回原樣不會被丟掉', async () => {
  const store = await page()
  store.change(1, { body: 'B' })
  const saving = store.save(1, 'draft')
  store.change(1, { body: 'A' })
  await release(0, 'fail'); await saving
  store.change(1, { body: 'AA' }); store.change(1, { body: 'A' })
  assert.deepEqual([disk.S01[0].body, store.values(1).body, store.edits.get('S01/1').base], ['B', 'A', 'h'])
  const again = store.save(1, 'draft'); await release()
  assert.equal(await again, 'failed')
  assert.equal(store.conflicts.get('S01/1').body, 'B')
})

test('已寫入但沒收到回應時，重按保存會認出是同一版', async () => {
  const store = await page()
  store.change(1, { body: 'B' })
  const saving = store.save(1, 'draft'); await release(0, 'fail'); await saving
  const again = store.save(1, 'draft'); await release()
  assert.equal(await again, 'saved')
  assert.deepEqual([store.edits.size, store.conflicts.size, store.notes.size, store.saved(1).hash], [0, 0, 0, 'h+'])
})

test('保存結果不明時，較早的讀取不能清掉改回的內容', async () => {
  const store = await page()
  store.change(1, { body: 'B' })
  const loading = store.load('S01'), saving = store.save(1, 'draft')
  store.change(1, { body: 'A' })
  await release(1, 'fail'); await saving
  await release()
  assert.equal(queue.length, 1)
  await release(); await loading
  assert.deepEqual([store.saved(1).body, store.values(1).body, store.edits.get('S01/1').base], ['B', 'A', 'h'])
})

test('重送時去掉理由空白後相同也算已保存，但依舊標準的定稿不算', async () => {
  const store = await page()
  store.change(1, { reason: ' 新理由 ' })
  const saving = store.save(1, 'draft'); await release(0, 'fail'); await saving
  const again = store.save(1, 'draft'); await release()
  assert.equal(await again, 'saved')
  disk.S01[1] = { ...disk.S01[1], status: 'confirmed', basis: 'old', hash: 'x' }
  const confirming = store.save(2, 'confirmed'); await release()
  assert.equal(await confirming, 'failed')
})

test('補存舊副本不會變成最新的一份', async () => {
  const one = await page()
  one.change(1, { body: 'B' })
  await new Promise(done => setTimeout(done, 3))
  const two = await page()
  two.change(1, { body: 'C' })
  await new Promise(done => setTimeout(done, 3))
  one.allStored()
  assert.equal(Object.keys(memory).length, 2)
  assert.equal((await page()).values(1).body, 'C')
})

test('放棄後恢復的另一份草稿，不會被先前的保存換掉基準', async () => {
  const one = await page(), two = await page()
  two.change(1, { body: 'D' })
  one.change(1, { body: 'B' })
  const saving = one.save(1, 'draft')
  one.change(1, { body: 'C' })
  one.discardAll()
  one.restore()
  const loading = one.load('S01')
  await release(1); await loading; await release(); await saving
  assert.deepEqual([queue.length, disk.S01[0].body, one.values(1).body, one.edits.get('S01/1').base], [0, 'B', 'D', 'h'])
  const next = one.save(1, 'draft'); await release()
  assert.equal(await next, 'failed')
  assert.equal(disk.S01[0].body, 'B')
})

test('真正的外部修改會衝突，兩版都保留，放棄後才清掉', async () => {
  const store = await page()
  store.change(1, { score: 1 })
  disk.S01[0] = { ...disk.S01[0], status: 'confirmed', hash: 'x' }
  const saving = store.save(1, 'draft'); await release()
  assert.equal(await saving, 'failed')
  assert.equal(store.conflicts.get('S01/1').meta.status, 'confirmed')
  assert.equal(store.values(1).score, 1)
  const loading = store.load('S01'); await release(); await loading
  assert.equal(store.edits.get('S01/1').base, 'h')
  assert.ok(store.conflicts.has('S01/1'))
  store.discard('S01/1')
  assert.equal(store.edits.size + store.conflicts.size + Object.keys(memory).length, 0)
})

test('只採用最後選的題目，舊快照不蓋掉剛保存的內容', async () => {
  const store = await page()
  const slow = store.load('S02'), fast = store.load('S03')
  await release(1); await release(0)
  assert.deepEqual([await slow, await fast, store.current.id], [false, true, 'S03'])
  store.change(1, { body: 'B' })
  const old = store.load('S03'), saving = store.save(1, 'draft')
  await release(1); await saving; await release()
  await release(); await old
  assert.equal(store.saved(1).body, 'B')
  assert.equal(store.saved(1).hash, 'h+')
})

test('換題後才完成的保存仍更新正確的題目', async () => {
  const store = await page()
  store.change(1, { body: 'B' })
  const saving = store.save(1, 'draft'), loading = store.load('S02')
  await release(1); await loading; await release(); await saving
  assert.equal(store.current.id, 'S02')
  assert.equal(store.saved(1).body, 'A')
  assert.equal(store.edits.size, 0)
})

test('寫不進或讀不到暫存時不中斷，並知道尚未暫存', async () => {
  const store = await page()
  store.change(1, { body: 'B' })
  assert.equal(store.allStored(), true)
  broken = 'full'
  store.change(1, { body: 'BB' })
  assert.deepEqual([store.allStored(), store.values(1).body, Object.keys(memory).length], [false, 'BB', 1])
  broken = null
  store.change(1, { body: 'BBB' })
  assert.deepEqual([store.allStored(), Object.keys(memory).length], [true, 1])
  broken = 'read'
  const blocked = await page()
  blocked.change(1, { body: 'Z' })
  assert.deepEqual([blocked.allStored(), blocked.values(1).body], [false, 'Z'])
})

test('全部保存且定稿才算完成', async () => {
  for (const item of disk.S01) item.status = 'confirmed'
  const store = await page(), item = store.suite.cases[0]
  assert.equal(store.complete(item), true)
  store.change(1, { score: 1 })
  assert.equal(store.complete(item), false)
  store.discard('S01/1')
  disk.S01[1].status = 'draft'
  const loading = store.load('S01'); await release(); await loading
  assert.equal(store.complete(item), false)
  for (const patch of [{ wrong: true }, { stale: true }]) assert.equal(store.complete({ id: 'S02', answers: [1, 2, 3].map(n => ({ n, status: 'confirmed', ...patch })) }), false)
})

test('舊暫存多出的欄位會丟掉，內容仍恢復', async () => {
  memory['edit/demo/S01/1/x'] = JSON.stringify({ value: { body: 'B', score: 2, depth: 'fit', reason: 'r' }, base: 'h', at: 1 })
  const store = await page()
  assert.deepEqual(store.values(1), { body: 'B', score: 2, reason: 'r' })
  const saving = store.save(1, 'draft'), { data } = await release()
  assert.equal(await saving, 'saved')
  assert.equal('depth' in data, false)
})

test('現有答案都定稿就算完成，沒有答案不算', async () => {
  const store = await page()
  assert.equal(store.complete({ id: 'S09', answers: [{ n: 1, status: 'confirmed' }] }), true)
  assert.equal(store.complete({ id: 'S09', answers: [{ n: 1, status: 'confirmed' }, { n: 2, status: 'draft' }] }), false)
  assert.equal(store.complete({ id: 'S09', answers: [] }), false)
})
