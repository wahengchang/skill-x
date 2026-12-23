import MarkdownIt from '/markdown-it.mjs'
import { promptOf, tidy } from '/prompt.js'
import { configure, rendererFor } from '/render.js'
import { fields, safeStorage, Store } from '/store.js'

const SCORES = { 1: 'Unusable', 2: 'Needs major work', 3: 'Needs small fixes', 4: 'Ready to use' }

const md = configure(new MarkdownIt({ html: false, linkify: false }))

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

const open = new Set() // 正在編輯全文的答案
let touched

async function call(method, path, data) {
  let response
  try {
    response = await fetch(path, { method, headers: { 'X-Token': token, ...(data && { 'Content-Type': 'application/json' }) }, body: data && JSON.stringify(data) })
  } catch {
    throw new Error(!store.edits.size ? 'The server has stopped. Please reopen this tool.'
      : store.allStored() ? 'The server has stopped. Your edits are kept in this browser and will return when you reopen the tool. Copy anything important first.'
        : 'The server has stopped and some edits could not be kept. Copy them before closing this page.')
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
  navigator.clipboard.writeText(text()).then(() => { target.textContent = 'Copied'; setTimeout(() => { target.textContent = label }, 1500) }, () => say('Could not copy. Please select the text yourself.'))
} }, label)

function change(n, patch) {
  store.change(n, patch)
  touched = n
  marks()
  renewAction(n)
  if (!store.allStored()) say('This browser cannot keep unsaved edits. Remember to save.')
}

const STATES = { done: 'approved', dirty: 'unsaved', wrong: 'invalid', stale: 'to recheck' }
function marks() {
  const { suite, current } = store
  const group = suite.cases.find(item => item.id === current?.id)?.group
  $('groups').replaceChildren(...[...new Set(suite.cases.map(item => item.group).filter(Boolean))].map(name => {
    const items = suite.cases.filter(item => item.group === name)
    // 換分組時停在同一題，例如 L2 換到 M2。
    const same = items.find(item => item.id.slice(1) === current?.id.slice(1)) ?? items[0]
    const alert = ['dirty', 'wrong', 'stale'].find(state => items.some(item => item.answers.some(answer => store.state(item.id, answer) === state)))
    return el('button', { type: 'button', 'aria-pressed': name === group, title: alert ? `Has answers ${STATES[alert]}` : '', onclick: () => name !== group && load(same.id) },
      name, alert && name !== group && el('span', { className: 'dots' }, el('i', { className: alert })))
  }))
  $('cases').replaceChildren(...suite.cases.filter(item => item.group === group).map(item => {
    const states = item.answers.map(answer => store.state(item.id, answer))
    const count = name => states.filter(state => state === name).length
    const label = [`${count('done')}/${states.length} approved`, ...['dirty', 'wrong', 'stale'].filter(count).map(name => `${count(name)} ${STATES[name]}`)].join(', ')
    return el('button', { type: 'button', title: label, 'aria-label': `${item.id}, ${label}`, 'aria-current': item.id === current?.id, onclick: () => load(item.id) },
      item.id, el('span', { className: 'dots' }, ...states.map(state => el('i', { className: state }))))
  }))
  // 這一題都定稿後，才出現往下一題的按鈕。
  const at = suite.cases.findIndex(item => item.id === current?.id)
  const next = [...suite.cases.slice(at + 1), ...suite.cases.slice(0, at)].find(item => !store.complete(item))
  if (at >= 0 && store.complete(suite.cases[at])) $('cases').append(next
    ? el('button', { type: 'button', className: 'next', onclick: () => load(next.id) }, `Next: ${next.id} →`)
    : el('span', { className: 'next all' }, '✓ All done'))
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
  if (status === 'confirmed') {
    const { score, reason } = values(n), missing = [score == null && 'a score', !reason.trim() && 'a reason'].filter(Boolean)
    if (missing.length) {
      store.notes.set(key(n), `Add ${missing.join(' and ')} before approving.`)
      refresh(n)
      if (score != null) card(n).querySelector('.reason').focus()
      return
    }
  }
  const { id } = store.current, { turn } = store, name = key(n), before = saved(n).meta.status
  const outcome = await store.save(n, status)
  if (outcome === 'busy') return say('Still saving. Please try again in a moment.', true)
  marks()
  if (outcome === 'saved') say(status === 'confirmed' ? 'Approved' : before === 'confirmed' ? 'Back to draft' : 'Saved', true)
  if (store.current.id !== id) {
    if (outcome !== 'saved') say(`${id} answer ${n} was not saved. Go back to it to see why.`)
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
  if (store.edits.has(key(n))) return button('Save', 'save', 'draft')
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
  open.delete(key(n))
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
  const index = store.current.answers.map(({ n }, i) => open.has(key(n)) || store.conflicts.has(key(n)) ? i : -1).filter(i => i >= 0)
  if (index.length === 1) $('main').dataset.wide = index[0]; else delete $('main').dataset.wide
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
  const answer = saved(n), now = values(n), name = key(n)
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

  const editing = open.has(name), ai = answer.meta.ai_score
  const toggle = () => { if (editing) open.delete(name); else open.add(name); refresh(n); if (!editing) { const area = card(n).querySelector('textarea.text'); area.setSelectionRange(0, 0); area.focus({ preventScroll: true }); area.scrollTop = 0 } }
  let text
  if (editing) text = el('textarea', { className: 'text', value: now.body, spellcheck: false, 'aria-label': 'Answer', oninput: () => change(n, { body: text.value }) })
  else { text = preview(now.body); text.ondblclick = event => { if (!event.target.closest('summary')) toggle() } }
  const reason = el('textarea', { className: 'reason', title: 'Reason. Click to read or edit it', rows: 1, value: now.reason, placeholder: 'Why this score?', 'aria-label': 'Reason',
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
    now.score == null && el('span', { className: 'unrated' }, 'Not scored')),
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
        row('Score', file.score, mine.score),
        row('Reason', file.reason, mine.reason),
        file.body === mine.body ? row('Answer', 'Same', 'Same') : row('Answer', file.body, mine.body))),
  ]
}

$('brief').querySelector('summary').onclick = event => { if ($('brief').classList.contains('bare')) event.preventDefault() }
$('zoom').onclick = event => { if (event.target === $('zoom')) $('zoom').close() }

function render() {
  const { suite, current } = store
  marks()
  const more = Boolean(current.source.trim())
  if (more && current.answers.some(({ n }) => store.renewed.has(key(n)))) $('brief').open = true
  $('brief').querySelector('summary').replaceChildren(el('span', { className: 'title' }, current.description && el('small', {}, current.description), current.question), el('span', { className: 'side' },
    el('button', { type: 'button', className: 'change', onclick: event => { event.preventDefault(); event.stopPropagation(); editInput() } }, '✎ Edit input'),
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
    if ((unsaved || done) && !confirm(`${[unsaved && `Unsaved edits that will be lost: ${unsaved}.`, done && `Approved answers that will become new drafts: ${done}.`].filter(Boolean).join(' ')} Continue?`)) return
    try { job = await call('POST', '/api/rewrite', { id: current.id, basis: current.basis, question: question.value, source: source.value, scope }) } catch (error) { note.textContent = error.message; return }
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
  const act = path => async () => { try { await call('POST', path) } catch (error) { say(error.message) } }
  $('job').replaceChildren(...running ? [`AI is rewriting ${name}: ${job.done}/${job.ids.length} done, ${job.seconds}s. Nothing is replaced until it finishes.`, button('Cancel', act('/api/rewrite/cancel'))]
    : job?.state === 'failed' ? [`${job.error}. The input and answers were not changed.`, button('OK', () => { job = null; showJob() })]
      : job?.state === 'done' ? [`Rewrote ${name}.`,
        ...job.undo ? [button('Undo rewrite', async () => {
          if ([...store.edits.keys()].some(name => job.ids.includes(name.split('/')[0])) && !confirm('Unsaved edits will be lost. Undo the rewrite?')) return
          const { ids } = job
          try { await call('POST', '/api/rewrite/undo') } catch (error) { return say(error.message) }
          job = null
          await renew(ids)
          say('Rewrite undone', true)
        })] : [],
        button('OK', () => { job = null; showJob() })] : [])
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
  if (store.edits.size && !confirm('Discard all unsaved edits?')) return
  store.discardAll()
  open.clear()
  await start(store.current?.id)
}
$('stop').onclick = async () => {
  if (store.edits.size && !confirm('Discard unsaved edits and quit?')) return
  try { await call('POST', '/api/stop') } catch (error) { return say(error.message) }
  store.discardAll()
  clearInterval(ping)
  $('main').replaceChildren(el('p', {}, 'Stopped. You can close this page.'))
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
    else say('Nothing to save', true)
  }
})
const ping = setInterval(() => { call('POST', '/api/ping').catch(error => say(error.message)) }, 60_000)

async function start(id) {
  try {
    store.suite = await call('GET', '/api/suite')
    document.title = `${store.suite.suite} answer review`
    const { found, extra } = store.restore()
    if (await load(id ?? store.suite.cases[0].id) && found) say(`Restored unsaved edits: ${found}` + (extra ? `. Older copies, restored next time you open: ${extra}` : ''), true)
  } catch (error) { say(error.message) }
}
start().then(async () => {
  try { job = await call('GET', '/api/rewrite') } catch { return }
  if (job.state === 'running') watch(); else { job = null; showJob() }
})
startPainter()
