import MarkdownIt from '/markdown-it.mjs'
import { promptOf, tidy } from '/prompt.js'
import { fields, safeStorage, Store } from '/store.js'

const SCORES = { 1: '不可用', 2: '要大改', 3: '小改可用', 4: '可直接用' }

// 答案是不可信文字：不輸出 HTML、不載入圖片、連結只顯示文字。
const md = new MarkdownIt({ html: false, linkify: false })
const { escapeHtml } = md.utils
md.renderer.rules.image = (tokens, i) => escapeHtml(`［圖片：${tokens[i].content}］`)
md.renderer.rules.link_open = () => ''
md.renderer.rules.link_close = (tokens, i) => {
  let open = i
  while (open > 0 && tokens[open].type !== 'link_open') open--
  return escapeHtml(`（${tokens[open].attrGet('href') ?? ''}）`)
}
const fence = md.renderer.rules.fence
md.renderer.rules.fence = (tokens, i, ...rest) => tokens[i].info.trim() === 'mermaid'
  ? `<figure data-code="${escapeHtml(tokens[i].content)}"></figure>`
  : fence(tokens, i, ...rest)

const session = safeStorage(() => sessionStorage), local = safeStorage(() => localStorage)
let token = location.hash.slice(1)
if (token) { session.set('token', token); history.replaceState(null, '', '/') } else token = session.get('token') ?? ''

const $ = id => document.getElementById(id)
const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('aria-') || key === 'role') node.setAttribute(key, value)
    else node[key] = value
  }
  node.append(...children.filter(child => child !== null && child !== undefined && child !== false))
  return node
}

// 圖表由隔離的 iframe 畫成 SVG，再當成圖片顯示，圖裡的內容無法在這一頁執行。
const waiting = new Map(), drawn = new Map()
let painter
function startPainter() {
  painter ??= new Promise(resolve => {
    const frame = el('iframe', { src: '/diagram.html', className: 'painter', tabIndex: -1, 'aria-hidden': 'true' })
    frame.setAttribute('sandbox', 'allow-scripts')
    addEventListener('message', ({ source, data }) => {
      if (source !== frame.contentWindow) return
      if (data.ready) return resolve(frame)
      waiting.get(data.key)?.(data)
      waiting.delete(data.key)
    })
    document.body.append(frame)
  })
  return painter
}
function paint(code) {
  if (!drawn.has(code)) {
    drawn.set(code, startPainter().then(frame => new Promise(resolve => {
      const id = String(drawn.size) + Math.random()
      waiting.set(id, resolve)
      frame.contentWindow.postMessage({ key: id, code }, '*')
    })))
  }
  return drawn.get(code)
}
async function draw(figure) {
  const { code } = figure.dataset
  figure.append(el('p', { className: 'drawing' }, '圖表繪製中…'))
  const { svg, width, error } = await paint(code)
  if (error) return figure.replaceChildren(el('p', { className: 'note' }, '圖表語法有誤，無法顯示'), el('pre', {}, `${error}\n\n${code}`))
  const image = () => el('img', { src: 'data:image/svg+xml,' + encodeURIComponent(svg), alt: '圖表', width })
  figure.replaceChildren(el('button', { type: 'button', title: '放大', 'aria-label': '放大圖表', onclick: () => {
    const big = image()
    big.width = Math.max(width * 1.35, 900)
    $('zoom').replaceChildren(el('button', { type: 'button', 'aria-label': '關閉', title: '關閉', onclick: () => $('zoom').close() }, '✕'), big)
    $('zoom').showModal()
  } }, image()))
}

// 三欄並排，兩種工作順序：先讀答案再評分，或先看評分再核對答案。
let judge
function setOrder(value) {
  judge = value
  document.documentElement.dataset.order = judge ? 'judge' : 'read'
  $('order').textContent = judge ? '改成先讀答案' : '改成先看評分'
}
setOrder(local.get('order') === 'judge')

const open = new Set() // 正在編輯全文的答案
let touched

async function call(method, path, data) {
  let response
  try {
    response = await fetch(path, { method, headers: { 'X-Token': token, ...(data && { 'Content-Type': 'application/json' }) }, body: data && JSON.stringify(data) })
  } catch {
    throw new Error(!store.edits.size ? '服務已停止，請重新開啟這個工具。'
      : store.allStored() ? '服務已停止。修改暫存在這個瀏覽器，重新開啟後會恢復；重要內容請先複製。'
        : '服務已停止，而且有修改無法暫存。請先複製內容，不要關閉這一頁。')
  }
  const result = await response.json()
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status, data: result })
  return result
}
const store = new Store({ call, storage: local })
let fading
const say = (text, brief) => {
  clearTimeout(fading)
  $('message').textContent = text
  $('message').className = brief ? 'brief' : ''
  if (brief) fading = setTimeout(() => say(''), 2500)
}

const key = n => store.name(n)
const saved = n => store.saved(n)
const values = n => store.values(n)

// text 是函式，按下時才取得目前內容。
const copy = (label, text) => el('button', { type: 'button', className: 'copy', onclick: event => {
  event.preventDefault()
  event.stopPropagation()
  const { target } = event
  navigator.clipboard.writeText(text()).then(() => { target.textContent = '已複製'; setTimeout(() => { target.textContent = label }, 1500) }, () => say('無法複製，請手動選取。'))
} }, label)

function change(n, patch) {
  store.change(n, patch)
  touched = n
  marks()
  renewAction(n)
  if (!store.allStored()) say('瀏覽器無法暫存，請記得保存。')
}

const STATES = { done: '已定稿', dirty: '未保存', wrong: '格式有誤', stale: '需複查' }
function marks() {
  const { suite, current } = store
  const group = suite.cases.find(item => item.id === current?.id)?.group
  $('groups').replaceChildren(...[...new Set(suite.cases.map(item => item.group).filter(Boolean))].map(name => {
    const items = suite.cases.filter(item => item.group === name)
    // 換分組時停在同一題，例如 L2 換到 M2。
    const same = items.find(item => item.id.slice(1) === current?.id.slice(1)) ?? items[0]
    const alert = ['dirty', 'wrong', 'stale'].find(state => items.some(item => item.answers.some(answer => store.state(item.id, answer) === state)))
    return el('button', { type: 'button', 'aria-pressed': name === group, title: alert ? `有${STATES[alert]}的答案` : '', onclick: () => name !== group && load(same.id) },
      name, alert && name !== group && el('span', { className: 'dots' }, el('i', { className: alert })))
  }))
  $('cases').replaceChildren(...suite.cases.filter(item => item.group === group).map(item => {
    const states = item.answers.map(answer => store.state(item.id, answer))
    const count = name => states.filter(state => state === name).length
    const label = [`${count('done')}/${states.length} 已定稿`, ...['dirty', 'wrong', 'stale'].filter(count).map(name => `${count(name)} 份${STATES[name]}`)].join('，')
    return el('button', { type: 'button', title: label, 'aria-label': `${item.id}，${label}`, 'aria-current': item.id === current?.id, onclick: () => load(item.id) },
      item.id, el('span', { className: 'dots' }, ...states.map(state => el('i', { className: state }))))
  }))
  // 這一題都定稿後，才出現往下一題的按鈕。
  const at = suite.cases.findIndex(item => item.id === current?.id)
  const next = [...suite.cases.slice(at + 1), ...suite.cases.slice(0, at)].find(item => !store.complete(item))
  if (at >= 0 && store.complete(suite.cases[at])) $('cases').append(next
    ? el('button', { type: 'button', className: 'next', onclick: () => load(next.id) }, `下一題 ${next.id} →`)
    : el('span', { className: 'next all' }, '✓ 全部完成'))
}

async function load(id) {
  try {
    if (!await store.load(id)) return false
    touched = undefined
    say('')
    render()
    return true
  } catch (error) { say(error.message) }
}

async function save(n, status) {
  const { id } = store.current, { turn } = store, name = key(n), before = saved(n).meta.status
  const outcome = await store.save(n, status)
  if (outcome === 'busy') return say('上一次保存還沒完成，請稍後再按一次。', true)
  marks()
  if (outcome === 'saved') say(status === 'confirmed' ? '已定稿' : before === 'confirmed' ? '已改回草稿' : '已保存', true)
  if (store.current.id !== id) {
    if (outcome !== 'saved') say(`${id} 第 ${n} 份沒有保存，請回到該題查看。`)
    return
  }
  // 讀到新題目再請使用者決定。使用者若已選了別題，就等回到這一題時再讀。
  if (outcome === 'basis') return store.turn === turn ? load(id) : undefined
  // 正在編輯全文時只換按鈕，保留游標與復原紀錄。
  const old = card(n)
  if (outcome === 'saved' && old.querySelector('textarea.text') && !old.querySelector('.note')) renewAction(n)
  else refresh(n)
  if (store.notes.has(name) && !values(n).reason.trim()) card(n).querySelector('.reason').focus()
}

// 一個按鈕走完流程：有修改先保存，保存後才定稿。
function action(n) {
  const { meta, stale } = saved(n)
  const button = (text, className, status) => el('button', { type: 'button', className: 'go ' + className, disabled: !status, onclick: () => save(n, status) }, text)
  if (store.edits.has(key(n))) return button('保存', 'save', 'draft')
  if (stale) return Object.assign(button('重新定稿', 'stale', 'confirmed'), { title: '定稿後題目或背景有變，請再看一次' })
  if (meta.status !== 'confirmed') return button('定稿', '', 'confirmed')
  const undo = button('', 'done', 'draft')
  undo.title = '改回草稿'
  undo.setAttribute('aria-label', '已定稿，按一下改回草稿')
  undo.append(el('span', {}, '✓ 已定稿'), el('span', {}, '改回草稿'))
  return undo
}

// 回到檔案裡的版本。沒有未保存的修改時不顯示。
const cancel = n => el('button', { type: 'button', className: 'cancel', hidden: !store.edits.has(key(n)), onclick: () => {
  store.discard(key(n))
  open.delete(key(n))
  refresh(n)
  marks()
  say('已取消修改', true)
} }, '取消修改')
function renewAction(n) {
  card(n)?.querySelector('.cancel')?.replaceWith(cancel(n))
  card(n)?.querySelector('.go')?.replaceWith(action(n))
}

const pick = (className, label, options, chosen, choose) => el('div', { className, role: 'group', 'aria-label': label },
  ...options.map(([value, title, ...text]) => {
    const button = el('button', { type: 'button', title, 'aria-label': title, 'aria-pressed': value === chosen, onclick: () => {
      for (const other of button.parentNode.children) other.setAttribute('aria-pressed', other === button)
      choose(value)
    } }, ...text)
    return button
  }))

// 純文字答案不經 Markdown 排版，否則樹狀縮排會走樣。
const markdown = /^(#{1,6} |```|~~~|[-*+] |\d+\. |> |\|)|\*\*/m
function preview(body) {
  const node = el('div', { className: 'text doc', tabIndex: 0 })
  if (/^[ \t]*[├└│]/m.test(body) && !body.includes('```') || !markdown.test(body)) node.append(el('p', { className: 'plain' }, body))
  else node.innerHTML = md.render(body)
  for (const figure of node.querySelectorAll('figure')) draw(figure)
  return node
}

const card = n => $('main').querySelector(`[data-n="${n}"]`)
// 重畫一欄後，把焦點、游標和捲動位置放回原處，鍵盤可以接著操作。
function refresh(n) {
  const old = card(n)
  if (!old) return
  const at = old.contains(document.activeElement) ? document.activeElement : null
  const spot = at && ['.reason', 'textarea.text', '.go', '.pen'].find(name => at.matches(name))
  const caret = at?.selectionStart, scroll = old.querySelector('.text')?.scrollTop
  old.replaceWith(build(n))
  widen()
  const fresh = card(n), target = spot && fresh.querySelector(spot)
  target?.focus({ preventScroll: true })
  if (target?.matches('textarea')) target.setSelectionRange(caret, caret)
  if (fresh.querySelector('.text') && scroll) fresh.querySelector('.text').scrollTop = scroll
  fit(fresh.querySelector('.reason'))
}
function widen() {
  const index = store.current.answers.map(({ n }, i) => open.has(key(n)) || store.conflicts.has(key(n)) ? i : -1).filter(i => i >= 0)
  if (index.length === 1) $('main').dataset.wide = index[0]; else delete $('main').dataset.wide
}
function fit(area) {
  if (!area) return
  area.style.height = ''
  const full = judge || document.activeElement === area || area.matches(':hover')
  area.classList.toggle('full', full)
  if (full) area.style.height = Math.min(area.scrollHeight, 200) + 'px'
  else area.scrollTop = 0
}

function build(n) {
  const answer = saved(n), now = values(n), name = key(n)
  const root = el('article', { 'aria-label': `第 ${n} 份` })
  root.dataset.n = n
  if (answer.broken) {
    root.append(el('p', { className: 'note' }, `answers/${name}.md：${answer.problems.join('；')}`))
    return root
  }
  if (store.conflicts.has(name)) {
    root.append(...versus(n))
    return root
  }

  const editing = open.has(name), ai = answer.meta.ai_score
  const toggle = () => { if (editing) open.delete(name); else open.add(name); refresh(n); if (!editing) { const area = card(n).querySelector('textarea.text'); area.setSelectionRange(0, 0); area.focus({ preventScroll: true }); area.scrollTop = 0 } }
  let text
  if (editing) text = el('textarea', { className: 'text', value: now.body, spellcheck: false, 'aria-label': '答案', oninput: () => change(n, { body: text.value }) })
  else { text = preview(now.body); text.ondblclick = event => { if (!event.target.closest('summary')) toggle() } }
  const reason = el('textarea', { className: 'reason', rows: 1, value: now.reason, placeholder: '為什麼給這個分數？', 'aria-label': '理由',
    oninput: () => { change(n, { reason: reason.value }); fit(reason) }, onfocus: () => fit(reason), onblur: () => fit(reason), onmouseenter: () => fit(reason), onmouseleave: () => fit(reason) })

  root.append(
    text,
    el('button', { type: 'button', className: 'pen', title: editing ? '看排版後的樣子，還不會保存' : '編輯全文', 'aria-label': editing ? '預覽' : '編輯全文', 'aria-pressed': editing, onclick: toggle }, editing ? '預覽' : '✎'))
  const foot = el('div', { className: 'foot' })
  if (answer.problems.length) foot.append(el('p', { className: 'note' }, `需要修正：${answer.problems.join('；')}`))
  if (store.notes.has(name)) foot.append(el('p', { className: 'note', role: 'alert' }, store.notes.get(name)))
  foot.append(el('div', { className: 'rate' },
    pick('score', '分數', Object.entries(SCORES).map(([value, word]) => [Number(value), `${value} 分：${word}${Number(value) === ai ? '（AI 建議）' : ''}`, value, Number(value) === ai && el('i', { className: 'ai' })]), now.score, score => change(n, { score })),
    copy('複製', () => values(n).body)),
    ...judge ? [reason] : [el('div', { className: 'last' }, reason, cancel(n), action(n))])
  // 畫面由上到下就是工作順序，Tab 鍵也照這個順序走。
  if (judge) { root.prepend(foot); root.append(el('div', { className: 'last' }, cancel(n), action(n))) } else root.append(foot)
  return root
}

// 衝突時並排列出兩版，不同的欄位標出來。沒有強制覆蓋。
function versus(n) {
  const name = key(n), now = store.conflicts.get(name), mine = values(n)
  const file = now.broken ? { body: now.body } : fields(now)
  const row = (title, a, b) => el('tr', { className: a === b ? '' : 'differs' }, el('th', { scope: 'row' }, title), el('td', {}, String(a ?? '—')), el('td', {}, String(b ?? '—')))
  const status = { draft: '草稿', confirmed: '已定稿' }
  return [
    el('p', { className: 'note', role: 'alert' }, '沒有保存：檔案已在別處改過。'),
    el('p', { className: 'note' },
      el('button', { type: 'button', onclick: event => navigator.clipboard.writeText(mine.body).then(() => { event.target.textContent = '已複製' }, () => say('無法複製，請手動選取。')) }, '複製我的全文'),
      el('button', { type: 'button', onclick: () => { store.discard(name); load(store.current.id) } }, '放棄我的，改用檔案版本')),
    el('div', { className: 'text doc versus' },
      el('table', {},
        el('tr', {}, el('th', {}), el('th', { scope: 'col' }, '檔案版本'), el('th', { scope: 'col' }, '我的版本')),
        row('狀態', status[now.meta.status], store.edits.has(name) ? '未保存' : status[saved(n).meta.status]),
        row('分數', file.score, mine.score),
        row('理由', file.reason, mine.reason),
        file.body === mine.body ? row('全文', '相同', '相同') : row('全文', file.body, mine.body))),
  ]
}

$('brief').querySelector('summary').onclick = event => { if ($('brief').classList.contains('bare')) event.preventDefault() }
$('zoom').onclick = event => { if (event.target === $('zoom')) $('zoom').close() }

function render() {
  const { suite, current } = store
  marks()
  const more = Boolean(current.source.trim())
  $('brief').classList.toggle('bare', !more)
  if (!more) $('brief').open = false
  else if (current.answers.some(({ n }) => store.renewed.has(key(n)))) $('brief').open = true
  $('brief').querySelector('summary').replaceChildren(el('span', {}, current.description && el('small', {}, current.description), current.question), el('span', { className: 'side' },
    el('button', { type: 'button', className: 'change', onclick: event => { event.preventDefault(); event.stopPropagation(); editInput() } }, '✎ 修改 input'),
    copy('複製提示詞', () => current.prompt),
    more && el('span', { className: 'open' })))
  $('brief').querySelector('div').textContent = current.source
  $('main').replaceChildren(...current.answers.length ? current.answers.map(({ n }) => build(n)) : [el('p', {}, `還沒有答案。在對話中說「$bench-review 起草 ${suite.suite} ${current.id}」。`)])
  widen()
  for (const area of $('main').querySelectorAll('.reason')) fit(area)
  showJob()
}

// 修改 input：換掉題目或背景，由 AI 重寫答案、分數和理由。沒送出的內容留在瀏覽器。
function editInput() {
  const { current, suite } = store, slot = `input/${suite.suite}/${current.id}`
  let kept
  try { kept = JSON.parse(local.get(slot)) } catch { /* 沒有可用的暫存 */ }
  if (kept?.basis !== current.basis) kept = null
  const keep = () => local.set(slot, JSON.stringify({ basis: current.basis, question: question.value, source: source.value }))
  const question = el('textarea', { rows: 2, value: kept?.question ?? current.question, spellcheck: false, oninput: keep })
  const source = el('textarea', { className: 'long', value: kept?.source ?? current.source, spellcheck: false, oninput: keep })
  const note = el('p', { className: 'note', role: 'alert' })
  const submit = async scope => {
    const ids = scope === 'all' ? current.shared : [current.id]
    const unsaved = [...store.edits.keys()].filter(name => ids.includes(name.split('/')[0])).length
    const done = suite.cases.filter(item => ids.includes(item.id)).flatMap(item => item.answers).filter(answer => answer.status === 'confirmed').length
    if ((unsaved || done) && !confirm(`${[unsaved && `${unsaved} 份還沒保存的修改會消失`, done && `${done} 份已定稿的答案會換成新草稿`].filter(Boolean).join('，')}。要繼續嗎？`)) return
    try { job = await call('POST', '/api/rewrite', { id: current.id, basis: current.basis, question: question.value, source: source.value, scope }) } catch (error) { note.textContent = error.message; return }
    $('input').close()
    showJob()
    watch()
  }
  const many = current.shared.length > 1
  $('input').replaceChildren(
    el('label', {}, '題目', question),
    el('label', {}, '背景', source),
    many && el('p', { className: 'hint' }, `背景由 ${current.shared.join('、')} 共用。只重寫 ${current.id} 時，其他題不變。`) || '',
    el('p', { className: 'hint' }, '完整提示詞就是：題目、空一行、背景。'),
    note,
    el('div', { className: 'acts' },
      copy('複製提示詞', () => promptOf({ question: tidy(question.value).trim(), source: tidy(source.value).trimEnd() })),
      el('button', { type: 'button', onclick: () => $('input').close() }, '取消'),
      many && el('button', { type: 'button', className: 'go', onclick: () => submit('all') }, `${current.shared.length} 題都重寫`),
      el('button', { type: 'button', className: 'go save', onclick: () => submit('one') }, `重寫 ${current.id} 的答案`)))
  $('input').showModal()
}

let job, watching
function showJob() {
  const running = job?.state === 'running', name = job?.ids.length > 2 ? `${job.ids.length} 題` : job?.ids.join('、')
  $('main').inert = Boolean(running && job.ids.includes(store.current?.id))
  const button = (text, onclick) => el('button', { type: 'button', onclick }, text)
  const act = path => async () => { try { await call('POST', path) } catch (error) { say(error.message) } }
  $('job').replaceChildren(...running ? [`AI 正在重寫 ${name}，完成 ${job.done}/${job.ids.length}，已經 ${job.seconds} 秒。寫完才會替換。`, button('取消', act('/api/rewrite/cancel'))]
    : job?.state === 'failed' ? [`${job.error}。input 和答案都沒有改動。`, button('知道了', () => { job = null; showJob() })]
      : job?.state === 'done' ? [`已重寫 ${name}。`,
        ...job.undo ? [button('復原成之前的內容', async () => {
          if ([...store.edits.keys()].some(name => job.ids.includes(name.split('/')[0])) && !confirm('還沒保存的修改會消失。要復原嗎？')) return
          const { ids } = job
          try { await call('POST', '/api/rewrite/undo') } catch (error) { return say(error.message) }
          job = null
          await renew(ids)
          say('已復原', true)
        })] : [],
        button('知道了', () => { job = null; showJob() })] : [])
}
// 答案已換新，這些題目的舊修改不再適用。
async function renew(ids) {
  for (const name of [...store.edits.keys()]) if (ids.includes(name.split('/')[0])) store.discard(name)
  for (const name of [...open]) if (ids.includes(name.split('/')[0])) open.delete(name)
  await start(store.current?.id)
}
async function watch() {
  clearTimeout(watching)
  try { job = await call('GET', '/api/rewrite') } catch (error) { say(error.message) }
  if (job?.state === 'running') { watching = setTimeout(watch, 2000); return showJob() }
  if (job?.state === 'done') {
    for (const id of job.ids) local.remove(`input/${store.suite.suite}/${id}`)
    await renew(job.ids)
  }
  showJob()
}

$('order').onclick = () => {
  setOrder(!judge)
  local.set('order', judge ? 'judge' : 'read')
  $('more').open = false
  if (store.current) render()
}
$('reload').onclick = async () => {
  $('more').open = false
  if (store.edits.size && !confirm('放棄所有未保存的修改？')) return
  store.discardAll()
  open.clear()
  await start(store.current?.id)
}
$('stop').onclick = async () => {
  if (store.edits.size && !confirm('放棄未保存的修改並結束？')) return
  try { await call('POST', '/api/stop') } catch (error) { return say(error.message) }
  store.discardAll()
  clearInterval(ping)
  $('main').replaceChildren(el('p', {}, '已結束，可以關閉這一頁。'))
  document.querySelector('header').remove(); $('brief').remove(); $('job').remove()
}
// 平常靠暫存恢復；只有暫存失敗時才在離開前攔下。
addEventListener('beforeunload', event => { if (!store.allStored()) event.preventDefault() })
addEventListener('storage', () => store.allStored()) // 另一個分頁動過暫存
addEventListener('click', event => { for (const menu of document.querySelectorAll('.menu[open]')) if (!menu.contains(event.target)) menu.open = false })
addEventListener('keydown', event => {
  if (event.key === 'Escape') for (const menu of document.querySelectorAll('.menu[open]')) menu.open = false
  if ((event.metaKey || event.ctrlKey) && event.key === 's') {
    event.preventDefault()
    // 焦點不在任何一欄時，保存最後改過的那一份。
    const n = Number(document.activeElement.closest('article')?.dataset.n) || touched
    if (n && store.edits.has(key(n)) && !store.conflicts.has(key(n))) save(n, 'draft')
    else say('沒有要保存的修改', true)
  }
})
const ping = setInterval(() => { call('POST', '/api/ping').catch(error => say(error.message)) }, 60_000)

async function start(id) {
  try {
    store.suite = await call('GET', '/api/suite')
    document.title = `${store.suite.suite} 答案修訂`
    const { found, extra } = store.restore()
    if (await load(id ?? store.suite.cases[0].id) && found) say(`已恢復 ${found} 份還沒保存的修改` + (extra ? `；另有 ${extra} 份較舊的暫存，下次開啟時恢復` : ''), true)
  } catch (error) { say(error.message) }
}
start().then(async () => {
  try { job = await call('GET', '/api/rewrite') } catch { return }
  if (job.state === 'running') watch(); else { job = null; showJob() }
})
startPainter()
