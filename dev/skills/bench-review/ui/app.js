import MarkdownIt from '/markdown-it.mjs'
import { promptOf, tidy } from '/prompt.js'
import { configure, rendererFor } from '/render.js'
import { describe, drawList, FILTERS, nextSuite, overview, STATES } from '/list.js'
import { fields, safeStorage, Store } from '/store.js'

const SCORES = { 1: 'Unusable', 2: 'Needs major work', 3: 'Needs small fixes', 4: 'Ready to use' }

const md = configure(new MarkdownIt({ html: false, linkify: false }))

const session = safeStorage(() => sessionStorage), local = safeStorage(() => localStorage)
// 網址是 #<密碼>/<題組>/<題號>。密碼讀完就從網址拿掉，只留位置，重新整理會回到同一題。
let token = /^#([^/]+)/.exec(location.hash)?.[1]
if (token) { session.set('token', token); history.replaceState(null, '', '/#' + (location.hash.slice(token.length + 1) || '/')) } else token = session.get('token') ?? ''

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
  figure.append(el('p', { className: 'drawing' }, 'Drawing diagram…'))
  const { svg, width, error } = await paint(code)
  if (error) return figure.replaceChildren(el('p', { className: 'note' }, 'This diagram has a syntax error and cannot be shown.'), el('pre', {}, `${error}\n\n${code}`))
  const image = () => el('img', { src: 'data:image/svg+xml,' + encodeURIComponent(svg), alt: 'Diagram', width })
  figure.replaceChildren(el('button', { type: 'button', title: 'Enlarge', 'aria-label': 'Enlarge diagram', onclick: () => {
    const big = image()
    big.width = Math.max(width * 1.35, 900)
    $('zoom').replaceChildren(el('button', { type: 'button', 'aria-label': 'Close', title: 'Close', onclick: () => $('zoom').close() }, '✕'), big)
    $('zoom').showModal()
  } }, image()))
}

// 三欄並排，兩種工作順序：先讀答案再評分，或先看評分再核對答案。
let judge
function setOrder(value) {
  judge = value
  document.documentElement.dataset.order = judge ? 'judge' : 'read'
  $('order').textContent = judge ? 'Show answer first' : 'Show score first'
}
setOrder(local.get('order') === 'judge')

let touched

async function call(method, path, data) {
  let response
  try {
    response = await fetch(path, { method, headers: { 'X-Token': token, ...(data && { 'Content-Type': 'application/json' }) }, body: data && JSON.stringify(data) })
  } catch {
    throw new Error(![...stores.values()].some(each => each.edits.size) ? 'The server has stopped. Please reopen this tool.'
      : allStored() ? 'The server has stopped. Your edits are kept in this browser and will return when you reopen the tool. Copy anything important first.'
        : 'The server has stopped and some edits could not be kept. Copy them before closing this page.')
  }
  const result = await response.json()
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status, data: result })
  return result
}
// 每個題組各有一份編輯狀態。換題組時，未保存的修改和還在進行的保存都留在原處。
const stores = new Map()
let store // 目前（或最近一次）打開的題組
let atList = true
function storeFor(name) {
  if (!stores.has(name)) {
    const ask = (method, path, data) => call(method, `${path}${path.includes('?') ? '&' : '?'}suite=${name}`, data)
    // open：正在編輯全文的答案。rewriting：在這一頁啟動過重寫，離開再回來時要接著顯示結果。
    stores.set(name, Object.assign(new Store({ call: ask, storage: local }), { open: new Set(), rewriting: false }))
  }
  return stores.get(name)
}
// 每份都檢查，不因前一份失敗就略過後面的。
const allStored = () => [...stores.values()].map(each => each.allStored()).every(Boolean)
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

// 重新評分時可先收起舊分數。entered 記下這一輪親自填過的欄位；其餘顯示空白，填好才能定稿。
let hide = local.get('hide') === 'yes'
const entered = new Set(JSON.parse(session.get('entered') ?? '[]'))
const mark = (name, field) => `${store.suite.suite}/${name}/${field}`
const keepEntered = () => session.set('entered', JSON.stringify([...entered]))
function forget(name) { for (const field of ['score', 'reason']) entered.delete(mark(name, field)); keepEntered() }
// 重新整理後恢復的修改，與檔案不同的欄位也是使用者填的。
const filled = (n, field) => !hide || entered.has(mark(key(n), field)) || store.edits.has(key(n)) && (values(n)[field] ?? null) !== (fields(saved(n))[field] ?? null)
const shown = n => { const now = values(n); return { body: now.body, score: filled(n, 'score') ? now.score : null, reason: filled(n, 'reason') ? now.reason : '' } }

// text 是函式，按下時才取得目前內容。
const copy = (label, text) => el('button', { type: 'button', className: 'copy', onclick: event => {
  event.preventDefault()
  event.stopPropagation()
  const { target } = event
  navigator.clipboard.writeText(text()).then(() => { target.textContent = 'Copied'; setTimeout(() => { target.textContent = label }, 1500) }, () => say('Could not copy. Please select the text yourself.'))
} }, label)

function change(n, patch) {
  if (hide && !('body' in patch)) {
    // 只填一半時，另一半存成空白，不把看不到的舊內容一起存進去。
    const { score, reason } = shown(n)
    for (const field in patch) entered.add(mark(key(n), field))
    keepEntered()
    patch = { score, reason, ...patch }
  }
  store.change(n, patch)
  touched = n
  marks()
  renewAction(n)
  if (!allStored()) say('This browser cannot keep unsaved edits. Remember to save.')
}

const dots = states => el('span', { className: 'dots' }, ...states.map(state => el('i', { className: state })))
function marks() {
  if (atList) return
  const { suite, current } = store
  $('suite').textContent = suite.suite
  $('back').href = `#/${suite.suite}`
  const group = suite.cases.find(item => item.id === current?.id)?.group
  $('groups').replaceChildren(...[...new Set(suite.cases.map(item => item.group).filter(Boolean))].map(name => {
    const items = suite.cases.filter(item => item.group === name)
    // 換分組時停在同一題，例如 L2 換到 M2。
    const same = items.find(item => item.id.slice(1) === current?.id.slice(1)) ?? items[0]
    const alert = ['dirty', 'wrong', 'stale'].find(state => items.some(item => item.answers.some(answer => store.state(item.id, answer) === state)))
    return el('button', { type: 'button', 'aria-pressed': name === group, title: alert ? `Has answers ${STATES[alert]}` : '', onclick: () => name !== group && load(same.id) },
      name, alert && name !== group && el('span', { className: 'dots' }, el('i', { className: alert })))
  }))
  // 題目很多時只列出附近幾題，其餘從列表選，不佔用答案的空間。
  const peers = suite.cases.filter(item => item.group === group), here = peers.findIndex(item => item.id === current?.id)
  const near = peers.length > 12 ? peers.slice(Math.max(0, Math.min(here - 2, peers.length - 5))).slice(0, 5) : peers
  $('cases').replaceChildren(...near.map(item => {
    const states = item.answers.map(answer => store.state(item.id, answer))
    const label = describe(states)
    return el('button', { type: 'button', title: label, 'aria-label': `${item.id}, ${label}`, 'aria-current': item.id === current?.id, onclick: () => load(item.id) },
      item.id, dots(states))
  }))
  if (near.length < peers.length) $('cases').append(el('span', { className: 'spot' }, `${here + 1} / ${peers.length}`))
  // 這一題都定稿後，才出現往下一題的按鈕。
  const at = suite.cases.findIndex(item => item.id === current?.id)
  const next = [...suite.cases.slice(at + 1), ...suite.cases.slice(0, at)].find(item => !store.complete(item))
  const other = !next && nextSuite(survey(), suite.suite)
  if (at >= 0 && store.complete(suite.cases[at])) $('cases').append(other
    ? el('button', { type: 'button', className: 'next', onclick: () => location.replace(`#/${other.suite}/${other.id}`) }, `Next: ${other.suite} →`)
    : next
    ? el('button', { type: 'button', className: 'next', onclick: () => load(next.id) }, `Next: ${next.id} →`)
    : el('span', { className: 'next all' }, '✓ All done'))
}

async function load(id) {
  const here = store
  try {
    if (!await here.load(id) || here !== store || atList) return false
    // 換題只取代目前的網址，所以上一頁會回到列表。
    history.replaceState(null, '', `/#/${here.suite.suite}/${id}`)
    document.title = `${id} · ${here.suite.suite}`
    touched = undefined
    say('')
    render()
    return true
  } catch (error) { if (here === store && !atList) say(error.message) }
}

// 離開內頁前還沒送完的保存，列表要等它們結束才讀得到正確的進度。
const saving = new Set()
function save(n, status) {
  const work = submit(n, status).finally(() => saving.delete(work))
  saving.add(work)
  return work
}
async function submit(n, status) {
  if (status === 'confirmed') {
    const { score, reason } = shown(n), missing = [score == null && 'a score', !reason.trim() && 'a reason'].filter(Boolean)
    if (missing.length) {
      store.notes.set(key(n), `Add ${missing.join(' and ')} before approving.`)
      refresh(n)
      if (score != null) card(n).querySelector('.reason').focus()
      return
    }
  }
  const here = store, { id } = here.current, { turn } = here, name = key(n), before = saved(n).meta.status
  const outcome = await here.save(n, status)
  if (outcome === 'busy') return say('Still saving. Please try again in a moment.', true)
  marks()
  if (outcome === 'saved') say(status === 'confirmed' ? 'Approved' : before === 'confirmed' ? 'Back to draft' : 'Saved', true)
  if (atList || store !== here || store.current.id !== id) {
    if (outcome !== 'saved') say(`${here.suite.suite} ${id} answer ${n} was not saved. Go back to it to see why.`)
    return
  }
  // 讀到新題目再請使用者決定。使用者若已選了別題，就等回到這一題時再讀。
  if (outcome === 'basis') return store.turn === turn ? load(id) : undefined
  // 正在編輯全文時只換按鈕，保留游標與復原紀錄。
  const old = card(n)
  if (!old) return
  if (outcome === 'saved' && old.querySelector('textarea.text') && !old.querySelector('.note')) renewAction(n)
  else refresh(n)
  if (store.notes.has(name) && !values(n).reason.trim()) card(n).querySelector('.reason').focus()
}

// 一個按鈕走完流程：有修改先保存，保存後才定稿。
function action(n) {
  const { meta, stale } = saved(n)
  const button = (text, className, status) => el('button', { type: 'button', className: 'go ' + className, disabled: !status, onclick: () => save(n, status) }, text)
  if (store.edits.has(key(n))) return button('Save', 'save', 'draft')
  if (!filled(n, 'score') || !filled(n, 'reason')) return button('Approve', '', 'confirmed')
  if (stale) return Object.assign(button('Approve again', 'stale', 'confirmed'), { title: 'The question, rules or answer changed, or the approval record is missing. Please review again.' })
  if (meta.status !== 'confirmed') return button('Approve', '', 'confirmed')
  const undo = button('', 'done', 'draft')
  undo.title = 'Back to draft'
  undo.setAttribute('aria-label', 'Approved. Click to go back to draft')
  undo.append(el('span', {}, '✓ Approved'), el('span', {}, 'Back to draft'))
  return undo
}

// 回到檔案裡的版本。沒有未保存的修改時不顯示。
const cancel = n => el('button', { type: 'button', className: 'cancel', hidden: !store.edits.has(key(n)), onclick: () => {
  store.discard(key(n))
  store.open.delete(key(n))
  forget(key(n))
  refresh(n)
  marks()
  say('Changes discarded', true)
} }, 'Discard')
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

function preview(body) {
  const node = el('div', { className: 'text doc', tabIndex: 0 })
  node.innerHTML = rendererFor(body).html(body, md)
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
  const index = store.current.answers.map(({ n }, i) => store.open.has(key(n)) || store.conflicts.has(key(n)) ? i : -1).filter(i => i >= 0)
  if (index.length === 1 && !widths) $('main').dataset.wide = index[0]; else delete $('main').dataset.wide
  setGrips()
}

// 三欄寬度：拖動欄間的空隙調整，雙擊恢復等寬。存成比例，換題或改變視窗大小後照用。
const MIN_WIDTH = 300
let widths
function setWidths(next, keep = true) {
  widths = next?.length === 3 && next.every(value => value > 0) ? next : null
  if (widths) $('main').style.setProperty('--widths', widths.map(value => `minmax(0,${value}fr)`).join(' ')); else $('main').style.removeProperty('--widths')
  $('main').classList.toggle('sized', Boolean(widths))
  if (keep) { if (widths) local.set('widths', JSON.stringify(widths)); else local.remove('widths') }
}
try { setWidths(JSON.parse(local.get('widths')), false) } catch { /* 沒有可用的設定 */ }
const measure = () => [...$('main').querySelectorAll('article')].slice(0, 3).map(card => card.getBoundingClientRect().width)
// 只在相鄰兩欄之間移動，第三欄不變。
function moveGrip(i, start, by, keep) {
  const both = start[i] + start[i + 1], least = Math.min(MIN_WIDTH, both / 2), left = Math.min(Math.max(start[i] + by, least), both - least)
  const next = [...start]
  next[i] = left
  next[i + 1] = both - left
  delete $('main').dataset.wide
  setWidths(next.map(value => Math.round(value * 1000 / next.reduce((a, b) => a + b)) / 1000), keep)
}
function setGrips() {
  const cards = [...$('main').querySelectorAll('article')]
  for (const [i, each] of cards.entries()) {
    if (i > 1 || cards.length < 3 || each.querySelector(':scope>.grip')) continue
    const grip = el('div', { className: 'grip', role: 'separator', tabIndex: 0, title: 'Drag to resize. Double-click to reset', 'aria-orientation': 'vertical', 'aria-label': `Resize columns ${i + 1} and ${i + 2}` })
    grip.onpointerdown = event => {
      if (event.button) return
      event.preventDefault()
      const from = event.clientX, start = measure()
      let moved = false
      grip.setPointerCapture(event.pointerId)
      grip.onpointermove = ({ clientX }) => { if (moved ||= Math.abs(clientX - from) > 2) moveGrip(i, start, clientX - from, false) }
      grip.onlostpointercapture = () => { grip.onpointermove = null; if (moved) setWidths(widths) }
    }
    grip.ondblclick = () => { setWidths(null); widen() }
    grip.onkeydown = event => {
      const by = { ArrowLeft: -24, ArrowRight: 24 }[event.key]
      if (!by) return
      event.preventDefault()
      moveGrip(i, measure(), by, true)
    }
    each.append(grip)
  }
}
function fit(area) {
  if (!area) return
  area.style.height = ''
  // 先看評分時，評語在答案上方；滑過就展開會讓答案跳動，所以點了才展開。
  const full = document.activeElement === area || !judge && area.matches(':hover')
  area.classList.toggle('full', full)
  if (full) area.style.height = Math.min(area.scrollHeight, 200) + 'px'
  else area.scrollTop = 0
}

function build(n) {
  const answer = saved(n), now = shown(n), name = key(n)
  const root = el('article', { 'aria-label': `Answer ${n}` })
  root.dataset.n = n
  if (answer.broken) {
    root.append(el('p', { className: 'note' }, `answers/${name}.md: ${answer.problems.join('; ')}`))
    return root
  }
  if (store.conflicts.has(name)) {
    root.append(...versus(n))
    return root
  }

  const editing = store.open.has(name), ai = hide ? null : answer.meta.ai_score
  const toggle = () => { if (editing) store.open.delete(name); else store.open.add(name); refresh(n); if (!editing) { const area = card(n).querySelector('textarea.text'); area.setSelectionRange(0, 0); area.focus({ preventScroll: true }); area.scrollTop = 0 } }
  let text
  if (editing) text = el('textarea', { className: 'text', value: now.body, spellcheck: false, 'aria-label': 'Answer', oninput: () => change(n, { body: text.value }) })
  else { text = preview(now.body); text.ondblclick = event => { if (!event.target.closest('summary')) toggle() } }
  const reason = el('textarea', { className: 'reason', title: 'Reason. Click to read or edit it', rows: 1, value: now.reason, placeholder: filled(n, 'reason') || !saved(n).meta.reason ? 'Why this score?' : 'Why this score? (previous reason hidden)', 'aria-label': 'Reason',
    oninput: () => { change(n, { reason: reason.value }); fit(reason) }, onfocus: () => fit(reason), onblur: () => fit(reason), onmouseenter: () => fit(reason), onmouseleave: () => fit(reason) })

  // 複製和編輯都是針對答案，所以和答案放在一起。
  root.append(el('div', { className: 'answer' }, el('div', { className: 'tools' }, el('span', {}, 'Answer'),
    copy('Copy', () => values(n).body),
    el('button', { type: 'button', className: 'pen', title: editing ? 'See it formatted. This does not save' : 'Edit answer', 'aria-label': editing ? 'Preview' : 'Edit answer', 'aria-pressed': editing, onclick: toggle }, editing ? 'Preview' : '✎ Edit')), text))
  const foot = el('div', { className: 'foot' })
  if (answer.problems.length) foot.append(el('p', { className: 'note' }, `Needs fixing: ${answer.problems.join('; ')}`))
  if (store.notes.has(name)) foot.append(el('p', { className: 'note', role: 'alert' }, store.notes.get(name)))
  foot.append(el('div', { className: 'rate' },
    pick('score', 'Score', Object.entries(SCORES).map(([value, word]) => [Number(value), `${value}: ${word}${Number(value) === ai ? ' (AI suggestion)' : ''}`, value, Number(value) === ai && el('i', { className: 'ai' })]), now.score, score => { change(n, { score }); card(n).querySelector('.unrated')?.remove() }),
    now.score == null && el('span', { className: 'unrated' }, answer.meta.score != null && !filled(n, 'score') ? 'Score hidden' : 'Not scored')),
    ...judge ? [el('label', { className: 'why' }, 'Reason', reason)] : [el('div', { className: 'last' }, el('label', { className: 'why' }, 'Reason', reason), cancel(n), action(n))])
  // 畫面由上到下就是工作順序，Tab 鍵也照這個順序走。
  if (judge) { root.prepend(foot); root.append(el('div', { className: 'last' }, cancel(n), action(n))) } else root.append(foot)
  return root
}

// 衝突時並排列出兩版，不同的欄位標出來。沒有強制覆蓋。
function versus(n) {
  const name = key(n), now = store.conflicts.get(name), mine = values(n)
  const file = now.broken ? { body: now.body } : fields(now)
  const row = (title, a, b) => el('tr', { className: a === b ? '' : 'differs' }, el('th', { scope: 'row' }, title), el('td', {}, String(a ?? '—')), el('td', {}, String(b ?? '—')))
  const status = { draft: 'Draft', confirmed: 'Approved' }
  return [
    el('p', { className: 'note', role: 'alert' }, 'Not saved: the file was changed somewhere else.'),
    el('p', { className: 'note' },
      el('button', { type: 'button', onclick: event => navigator.clipboard.writeText(mine.body).then(() => { event.target.textContent = 'Copied' }, () => say('Could not copy. Please select the text yourself.')) }, 'Copy my answer'),
      el('button', { type: 'button', onclick: () => { store.discard(name); load(store.current.id) } }, 'Discard mine and use the file')),
    el('div', { className: 'text doc versus' },
      el('table', {},
        el('tr', {}, el('th', {}), el('th', { scope: 'col' }, 'File'), el('th', { scope: 'col' }, 'Mine')),
        row('Status', status[now.meta.status], store.edits.has(name) ? 'Unsaved' : status[saved(n).meta.status]),
        ...hide ? [row('Score and reason', 'Hidden', 'Hidden')] : [row('Score', file.score, mine.score), row('Reason', file.reason, mine.reason)],
        file.body === mine.body ? row('Answer', 'Same', 'Same') : row('Answer', file.body, mine.body))),
  ]
}

$('brief').querySelector('summary').onclick = event => { if ($('brief').classList.contains('bare')) event.preventDefault() }
$('zoom').onclick = event => { if (event.target === $('zoom')) $('zoom').close() }

function render() {
  const { suite, current } = store
  marks()
  $('brief').hidden = false
  const more = Boolean(current.source.trim())
  if (more && current.answers.some(({ n }) => store.renewed.has(key(n)))) $('brief').open = true
  $('brief').querySelector('summary').replaceChildren(el('span', { className: 'title' }, current.description && el('small', {}, current.description), current.question), el('span', { className: 'side' },
    suite.rewrite && el('button', { type: 'button', className: 'change', onclick: event => { event.preventDefault(); event.stopPropagation(); editInput() } }, '✎ Edit input'),
    copy('Copy prompt', () => current.prompt),
    el('span', { className: 'open' })))
  $('brief').querySelector('div').textContent = current.source
  // 題目最多顯示兩行。沒有背景時，題目放不下才需要展開。
  const was = $('brief').open, title = $('brief').querySelector('.title')
  $('brief').open = false
  const long = title.scrollHeight > title.clientHeight + 2
  $('brief').classList.toggle('plain', !more)
  $('brief').classList.toggle('bare', !more && !long)
  $('brief').open = was && (more || long)
  $('main').replaceChildren(...current.answers.length ? current.answers.map(({ n }) => build(n)) : [el('p', {}, `No answers yet. In the chat, say: $bench-review draft ${suite.suite} ${current.id}`)])
  widen()
  for (const area of $('main').querySelectorAll('.reason')) fit(area)
  showJob()
}

// 修改 input：換掉題目或背景，由 AI 重寫答案、分數和理由。沒送出的內容留在瀏覽器。
function editInput() {
  const here = store, { current, suite } = here, slot = `input/${suite.suite}/${current.id}`
  let kept
  try { kept = JSON.parse(local.get(slot)) } catch { /* 沒有可用的暫存 */ }
  if (kept?.basis !== current.basis) kept = null
  const keep = () => local.set(slot, JSON.stringify({ basis: current.basis, question: question.value, source: source.value }))
  const question = el('textarea', { rows: 2, value: kept?.question ?? current.question, spellcheck: false, oninput: keep })
  const source = el('textarea', { className: 'long', value: kept?.source ?? current.source, spellcheck: false, oninput: keep })
  const note = el('p', { className: 'note', role: 'alert' })
  const submit = async scope => {
    const ids = scope === 'all' ? current.shared : [current.id]
    const unsaved = [...here.edits.keys()].filter(name => ids.includes(name.split('/')[0])).length
    const done = suite.cases.filter(item => ids.includes(item.id)).flatMap(item => item.answers).filter(answer => answer.status === 'confirmed').length
    if ((unsaved || done) && !confirm(`${[unsaved && `Unsaved edits that will be lost: ${unsaved}.`, done && `Approved answers that will become new drafts: ${done}.`].filter(Boolean).join(' ')} Continue?`)) return
    let begun
    try { begun = await here.call('POST', '/api/rewrite', { id: current.id, basis: current.basis, question: question.value, source: source.value, scope }) } catch (error) { note.textContent = error.message; return }
    here.rewriting = true
    if (here !== store || atList) return
    job = begun
    $('input').close()
    showJob()
    watch()
  }
  const many = current.shared.length > 1
  $('input').replaceChildren(
    el('label', {}, 'Question', question),
    el('label', {}, 'Context', source),
    many && el('p', { className: 'hint' }, `${current.shared.join(', ')} share this context. Rewriting only ${current.id} leaves the others unchanged.`) || '',
    el('p', { className: 'hint' }, 'The full prompt is the question, a blank line, then the context.'),
    note,
    el('div', { className: 'acts' },
      copy('Copy prompt', () => promptOf({ question: tidy(question.value).trim(), source: tidy(source.value).trimEnd() })),
      el('button', { type: 'button', onclick: () => $('input').close() }, 'Cancel'),
      many && el('button', { type: 'button', className: 'go', onclick: () => submit('all') }, `Rewrite all ${current.shared.length} questions`),
      el('button', { type: 'button', className: 'go save', onclick: () => submit('one') }, `Rewrite ${current.id} answers`)))
  $('input').showModal()
}

let job, watching
function showJob() {
  const running = job?.state === 'running', name = job?.ids.length > 2 ? `${job.ids.length} questions` : job?.ids.join(', ')
  $('main').inert = Boolean(running && job.ids.includes(store.current?.id))
  const button = (text, onclick) => el('button', { type: 'button', onclick }, text)
  const act = path => async () => { try { await store.call('POST', path) } catch (error) { say(error.message) } }
  $('job').replaceChildren(...running ? [`AI is rewriting ${name}: ${job.done}/${job.ids.length} done, ${job.seconds}s. Nothing is replaced until it finishes.`, button('Cancel', act('/api/rewrite/cancel'))]
    : job?.state === 'failed' ? [`${job.error}. The input and answers were not changed.`, button('OK', () => { job = null; showJob() })]
      : job?.state === 'done' ? [`Rewrote ${name}.`,
        ...job.undo ? [button('Undo rewrite', async () => {
          if ([...store.edits.keys()].some(name => job.ids.includes(name.split('/')[0])) && !confirm('Unsaved edits will be lost. Undo the rewrite?')) return
          const { ids } = job
          try { await store.call('POST', '/api/rewrite/undo') } catch (error) { return say(error.message) }
          job = null
          await renew(ids)
          say('Rewrite undone', true)
        })] : [],
        button('OK', () => { job = null; showJob() })] : [])
}
// 答案已換新，這些題目的舊修改不再適用。
async function renew(ids) {
  for (const name of [...store.edits.keys()]) if (ids.includes(name.split('/')[0])) store.discard(name)
  for (const name of [...store.open]) if (ids.includes(name.split('/')[0])) store.open.delete(name)
  for (const slot of [...entered]) { const [suite, id] = slot.split('/'); if (suite === store.suite.suite && ids.includes(id)) entered.delete(slot) }
  keepEntered()
  await start(store.current?.id)
}
async function watch() {
  clearTimeout(watching)
  const here = store
  let now = job
  try { now = await here.call('GET', '/api/rewrite') } catch (error) { say(error.message) }
  if (here !== store || atList) return
  job = now
  if (job?.state === 'running') { watching = setTimeout(watch, 2000); return showJob() }
  here.rewriting = false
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
function setHide(value) {
  hide = value
  $('hide').textContent = hide ? 'Show previous scores' : 'Hide previous scores'
}
setHide(hide)
$('hide').onclick = () => {
  // 每次打開都是新的一輪。
  if (!hide) { entered.clear(); keepEntered() }
  setHide(!hide)
  local.set('hide', hide ? 'yes' : 'no')
  $('more').open = false
  if (atList) { paintList(); say(hide ? 'Previous scores are hidden' : 'Previous scores are shown', true) }
  else if (store.current) render()
}
$('reload').onclick = async () => {
  $('more').open = false
  if (atList) return showList(chosen)
  if (store.edits.size && !confirm('Discard all unsaved edits?')) return
  store.discardAll()
  store.open.clear()
  await start(store.current?.id)
}
$('stop').onclick = async () => {
  if ([...stores.values()].some(each => each.edits.size) && !confirm('Discard unsaved edits and quit?')) return
  try { await call('POST', '/api/stop') } catch (error) { return say(error.message) }
  for (const each of stores.values()) each.discardAll()
  clearInterval(ping)
  removeEventListener('hashchange', route)
  document.body.dataset.view = 'list'
  $('list').replaceChildren(el('p', {}, 'Stopped. You can close this page.'))
  document.querySelector('header').remove(); $('stage').remove()
}
// 平常靠暫存恢復；只有暫存失敗時才在離開前攔下。
addEventListener('beforeunload', event => { if (!allStored()) event.preventDefault() })
addEventListener('storage', allStored) // 另一個分頁動過暫存
addEventListener('click', event => { for (const menu of document.querySelectorAll('.menu[open]')) if (!menu.contains(event.target)) menu.open = false })
addEventListener('keydown', event => {
  if (event.key === 'Escape') for (const menu of document.querySelectorAll('.menu[open]')) menu.open = false
  if ((event.metaKey || event.ctrlKey) && event.key === 's') {
    event.preventDefault()
    if (atList) return
    // 焦點不在任何一欄時，保存最後改過的那一份。
    const n = Number(document.activeElement.closest('article')?.dataset.n) || touched
    if (n && store.edits.has(key(n)) && !store.conflicts.has(key(n))) save(n, 'draft')
    else say('Nothing to save', true)
  }
})
const ping = setInterval(() => { call('POST', '/api/ping').catch(error => say(error.message)) }, 60_000)

// 重新讀取目前題組。restore 只在第一次打開或放棄修改後使用，避免換掉記憶體裡較新的內容。
async function start(id, restore = true) {
  const here = store
  try {
    const suite = await here.call('GET', '/api/suite')
    if (here !== store || atList) return
    here.suite = suite
    const { found, extra } = restore ? here.restore() : {}
    const first = suite.cases.find(item => item.id === id) ?? suite.cases.find(item => !here.complete(item)) ?? suite.cases[0]
    if (!first) return say('This question set has no questions.')
    if (await load(first.id) && found) say(`Restored unsaved edits: ${found}` + (extra ? `. Older copies, restored next time you open: ${extra}` : ''), true)
  } catch (error) { if (here === store && !atList) say(error.message) }
}

// 列表頁
let suites = [], filter = Object.hasOwn(FILTERS, session.get('filter') ?? '') ? session.get('filter') : 'all', chosen = session.get('suite'), scroll = 0, visit = 0
// 開過的題組看目前的編輯狀態；還沒開的看瀏覽器裡有沒有上次留下的暫存。
function survey() {
  const kept = local.keys()
  return overview(suites, (suite, id, n) => {
    const opened = stores.get(suite)
    return opened?.suite ? opened.edits.has(`${id}/${n}`) : kept.some(key => key.startsWith(`edit/${suite}/${id}/${n}/`) || key === `edit/${suite}/${id}/${n}`)
  })
}
const pane = () => $('list').querySelector('.pane')
function paintList() {
  const pressed = document.activeElement?.closest('#list [role=group]')?.getAttribute('aria-label')
  chosen = drawList($('list'), el, survey(), { suite: chosen, filter, hide }, {
    select: name => { chosen = name; scroll = 0; paintList() },
    choose: name => { filter = name; session.set('filter', name); scroll = 0; paintList() },
  })
  // 位置寫進網址，重新整理和上一頁會回到同一個題組。
  if (chosen) { session.set('suite', chosen); history.replaceState(null, '', `/#/${chosen}`) }
  pane().scrollTop = scroll
  if (pressed) $('list').querySelector(`[aria-label="${pressed}"] [aria-pressed=true]`)?.focus({ preventScroll: true })
}
async function showList(name) {
  const turn = ++visit, from = !atList && store?.current && `#/${store.suite.suite}/${store.current.id}`
  atList = true
  clearTimeout(watching)
  document.body.dataset.view = 'list'
  document.title = 'Review'
  if (name && name !== chosen) { chosen = name; scroll = 0 }
  if (suites.length) paintList()
  try {
    await Promise.allSettled([...saving])
    const latest = await call('GET', '/api/suites')
    if (turn !== visit) return
    suites = latest
    if (name && !suites.some(({ suite }) => suite === name)) { say(`Question set not found: ${name}`); chosen = null }
    // 沒有指定時，先看第一個還有工作的題組。
    chosen ??= nextSuite(survey())?.suite ?? null
    paintList()
    // 鍵盤從剛才那一題接著走。
    if (from) [...$('list').querySelectorAll('a')].find(link => link.getAttribute('href') === from)?.focus({ preventScroll: true })
  } catch (error) { if (turn === visit) say(error.message) }
}
$('list').addEventListener('scroll', event => { if (atList && event.target === pane()) scroll = event.target.scrollTop }, true)

async function enter(name, id) {
  const turn = ++visit, known = Boolean(stores.get(name)?.suite)
  atList = false
  clearTimeout(watching)
  store = storeFor(name)
  touched = undefined
  job = null
  // 讀到新內容前先清空，不讓上一個題組的畫面留著被操作。
  document.body.dataset.view = 'case'
  for (const part of ['main', 'groups', 'cases', 'job']) $(part).replaceChildren()
  $('main').inert = false
  $('brief').hidden = true
  $('suite').textContent = name
  $('back').href = `#/${name}`
  await Promise.allSettled([...saving])
  if (turn !== visit) return
  await start(id, !known)
  if (turn !== visit) return
  try {
    const now = await store.call('GET', '/api/rewrite')
    if (turn !== visit) return
    if (now.state === 'running' || store.rewriting) watch()
    // 用來決定整組評完後接到哪一組。
    const latest = await call('GET', '/api/suites')
    if (turn === visit) { suites = latest; if (store.current) marks() }
  } catch { /* 讀不到只是少了「下一組」按鈕 */ }
}

function route() {
  for (const box of document.querySelectorAll('dialog[open]')) box.close()
  $('more').open = false
  say('')
  const [, name, id] = /^#\/([a-z0-9][a-z0-9-]*)(?:\/([A-Z][0-9]+))?$/.exec(location.hash) ?? []
  return id ? enter(name, id) : showList(name)
}
addEventListener('hashchange', route)
route()
startPainter()
