import MarkdownIt from '/markdown-it.mjs'

const SCORES = { 1: '不可用', 2: '要大改', 3: '小改可用', 4: '可直接用' }
const DEPTHS = { too_shallow: '太少', fit: '剛好', too_deep: '太多' }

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

let token = location.hash.slice(1)
if (token) { sessionStorage.setItem('token', token); history.replaceState(null, '', '/') } else token = sessionStorage.getItem('token') ?? ''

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
setOrder(localStorage.getItem('order') === 'judge')

let suite, current, touched
const edits = new Map() // 「題號/編號」→ 未保存的修改，換題時不會遺失
const bases = new Map() // 開始修改時的檔案雜湊；保存時以它比對，不會蓋掉期間的外部修改
// 未保存的修改同時暫存在瀏覽器，關掉分頁或重新整理後可以恢復。
const slot = name => `edit/${suite.suite}/${name}`
function keep(name, value, base) {
  edits.set(name, value)
  bases.set(name, base)
  try { localStorage.setItem(slot(name), JSON.stringify({ value, base })) } catch { say('瀏覽器無法暫存，請記得保存。') }
}
function drop(name) {
  edits.delete(name)
  bases.delete(name)
  localStorage.removeItem(slot(name))
}
function restore() {
  for (const item of suite.cases) for (const { n } of item.answers) {
    const name = `${item.id}/${n}`
    try {
      const { value, base } = JSON.parse(localStorage.getItem(slot(name)))
      edits.set(name, value)
      bases.set(name, base)
    } catch { /* 沒有暫存 */ }
  }
  return edits.size
}
const open = new Set() // 正在編輯全文的答案
const notes = new Map() // 每份答案的錯誤訊息
const conflicts = new Map() // 「題號/編號」→ { now, file }

async function call(method, path, data) {
  let response
  try {
    response = await fetch(path, { method, headers: { 'X-Token': token, ...(data && { 'Content-Type': 'application/json' }) }, body: data && JSON.stringify(data) })
  } catch { throw new Error('服務已停止。修改已暫存，重新開啟這個工具就會恢復。') }
  const result = await response.json()
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status, data: result })
  return result
}
let fading
const say = (text, brief) => {
  clearTimeout(fading)
  $('message').textContent = text
  $('message').className = brief ? 'brief' : ''
  if (brief) fading = setTimeout(() => say(''), 2500)
}

const key = n => `${current.id}/${n}`
const saved = n => current.answers.find(answer => answer.n === n)
const fields = answer => ({ body: answer.body, score: answer.meta.score, depth: answer.meta.depth, reason: answer.meta.reason ?? '' })
const values = n => edits.get(key(n)) ?? fields(saved(n))

function change(n, patch) {
  const next = { ...values(n), ...patch }
  touched = n
  const same = Object.entries(fields(saved(n))).every(([name, value]) => next[name] === value)
  if (same) drop(key(n)); else keep(key(n), next, bases.get(key(n)) ?? saved(n).hash)
  marks()
  card(n)?.querySelector('.go')?.replaceWith(action(n))
}

function marks() {
  $('cases').replaceChildren(...suite.cases.map(item => {
    const states = item.answers.map(answer => edits.has(`${item.id}/${answer.n}`) ? 'dirty' : answer.stale ? 'stale' : answer.status === 'confirmed' ? 'done' : '')
    const count = name => states.filter(state => state === name).length
    const label = [`${count('done')}/${states.length} 已定稿`, count('dirty') && `${count('dirty')} 份未保存`, count('stale') && `${count('stale')} 份需複查`].filter(Boolean).join('，')
    return el('button', { type: 'button', title: label, 'aria-label': `${item.id}，${label}`, 'aria-current': item.id === current?.id, onclick: () => load(item.id) },
      item.id, el('span', { className: 'dots' }, ...states.map(state => el('i', { className: state }))))
  }))
  // 這一題三份都定稿後，才出現往下一題的按鈕。
  const open = item => item.answers.some(answer => answer.status !== 'confirmed' || answer.stale) || !item.answers.length
  const at = suite.cases.findIndex(item => item.id === current?.id)
  const next = [...suite.cases.slice(at + 1), ...suite.cases.slice(0, at)].find(open)
  if (at >= 0 && !open(suite.cases[at])) $('cases').append(next
    ? el('button', { type: 'button', className: 'next', onclick: () => load(next.id) }, `下一題 ${next.id} →`)
    : el('span', { className: 'next all' }, '✓ 全部完成'))
}

async function load(id) {
  try {
    current = await call('GET', '/api/case?id=' + encodeURIComponent(id))
    touched = undefined
    say('')
    render()
  } catch (error) { say(error.message) }
}

async function save(n, status) {
  const id = current.id, name = key(n), input = values(n), before = saved(n).meta.status
  try {
    const result = await call('PUT', '/api/answer', { id, n, hash: bases.get(name) ?? saved(n).hash, status, ...input })
    const latest = edits.get(name)
    if (!latest || latest === input) drop(name)
    else keep(name, latest, result.hash) // 保存途中又打了字
    notes.delete(name)
    suite = await call('GET', '/api/suite')
    if (current.id === id) current.answers = current.answers.map(answer => answer.n === n ? result : answer)
    say(status === 'confirmed' ? '已定稿' : before === 'confirmed' ? '已改回草稿' : '已保存', true)
  } catch (error) {
    if (error.data?.current) conflicts.set(name, { now: error.data.current, file: true })
    else notes.set(name, error.message)
  }
  marks()
  if (current.id !== id) return
  refresh(n)
  if (notes.has(name) && !input.reason.trim()) card(n).querySelector('.reason').focus()
}

// 一個按鈕走完流程：有修改先保存，保存後才定稿。
function action(n) {
  const { meta, stale } = saved(n)
  const button = (text, className, status) => el('button', { type: 'button', className: 'go ' + className, disabled: !status, onclick: () => save(n, status) }, text)
  if (edits.has(key(n))) return button('保存', 'save', 'draft')
  if (stale) return Object.assign(button('重新定稿', 'stale', 'confirmed'), { title: '定稿後題目或判準有變，請再看一次' })
  if (meta.status !== 'confirmed') return button('定稿', '', 'confirmed')
  const undo = button('', 'done', 'draft')
  undo.title = '改回草稿'
  undo.setAttribute('aria-label', '已定稿，按一下改回草稿')
  undo.append(el('span', {}, '✓ 已定稿'), el('span', {}, '改回草稿'))
  return undo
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
  const index = current.answers.map(({ n }, i) => open.has(key(n)) ? i : -1).filter(i => i >= 0)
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
  const conflict = conflicts.get(name)
  if (conflict) {
    root.append(el('p', { className: 'note' }, conflict.file ? '沒有保存：檔案已在別處改過。以下是檔案版本。' : '沒有保存：以下是你的版本。'),
      el('p', { className: 'note' },
        el('button', { type: 'button', onclick: () => { conflict.file = !conflict.file; refresh(n) } }, conflict.file ? '看我的版本' : '看檔案版本'),
        el('button', { type: 'button', onclick: event => navigator.clipboard.writeText(now.body).then(() => { event.target.textContent = '已複製' }, () => say('無法複製，請手動選取。')) }, '複製我的全文'),
        el('button', { type: 'button', onclick: () => {
          current.answers = current.answers.map(old => old.n === n ? { ...old, ...conflict.now } : old)
          drop(name); conflicts.delete(name); marks(); refresh(n)
        } }, '改用檔案版本')))
    const shown = conflict.file ? (conflict.now.broken ? { body: conflict.now.body } : fields(conflict.now)) : now
    root.append(el('p', { className: 'note' }, `${shown.score ?? '—'} 分　${shown.reason ?? ''}`), el('pre', { className: 'text doc' }, el('p', { className: 'plain' }, shown.body)))
    return root
  }

  const editing = open.has(name), check = answer.precheck, ai = answer.meta.ai_score
  const toggle = () => { if (editing) open.delete(name); else open.add(name); refresh(n); if (!editing) { const area = card(n).querySelector('textarea.text'); area.setSelectionRange(0, 0); area.focus({ preventScroll: true }); area.scrollTop = 0 } }
  let text
  if (editing) text = el('textarea', { className: 'text', value: now.body, spellcheck: false, 'aria-label': '答案', oninput: () => change(n, { body: text.value }) })
  else { text = preview(now.body); text.ondblclick = event => { if (!event.target.closest('summary')) toggle() } }
  const reason = el('textarea', { className: 'reason', rows: 1, value: now.reason, placeholder: '為什麼給這個分數？', 'aria-label': '理由',
    oninput: () => { change(n, { reason: reason.value }); fit(reason) }, onfocus: () => fit(reason), onblur: () => fit(reason), onmouseenter: () => fit(reason), onmouseleave: () => fit(reason) })

  root.append(
    text,
    el('button', { type: 'button', className: 'pen', title: editing ? '完成編輯' : '編輯全文', 'aria-label': editing ? '完成編輯' : '編輯全文', 'aria-pressed': editing, onclick: toggle }, editing ? '✓' : '✎'))
  const foot = el('div', { className: 'foot' })
  if (check && !check.pass) foot.append(el('p', { className: 'note' }, `初篩：${check.reason}`))
  if (notes.has(name)) foot.append(el('p', { className: 'note', role: 'alert' }, notes.get(name)))
  foot.append(
    pick('score', '分數', Object.entries(SCORES).map(([value, word]) => [Number(value), `${value} 分：${word}${Number(value) === ai ? '（AI 建議）' : ''}`, value, Number(value) === ai && el('i', { className: 'ai' })]), now.score, score => change(n, { score })),
    ...judge ? [reason] : [el('div', { className: 'last' }, reason, action(n))])
  // 畫面由上到下就是工作順序，Tab 鍵也照這個順序走。
  if (judge) { root.prepend(foot); root.append(el('div', { className: 'last' }, action(n))) } else root.append(foot)
  return root
}

// 不需要審的資訊集中在這裡，打開時才計算。
function facts() {
  const good = current.answers.filter(answer => !answer.broken)
  const row = (title, cell) => el('tr', {}, el('th', { scope: 'row' }, title), ...good.map(answer => el('td', {}, cell(answer))))
  $('facts').querySelector('div').replaceChildren(el('table', {},
    row('', ({ n }) => `第 ${n} 份`),
    row('內容量', ({ n }) => pick('pick', `第 ${n} 份內容量`, Object.entries(DEPTHS).map(([value, word]) => [value, `內容量${word}`, word]), values(n).depth, depth => change(n, { depth }))),
    row('字數', ({ n }) => String([...values(n).body.replace(/\s/g, '')].length)),
    row('來源', ({ meta }) => meta.origin === 'ai-draft' ? 'AI 起草' : meta.origin ?? '未知'),
    row('AI 給分', ({ meta }) => String(meta.ai_score ?? '—')),
    row('程式初篩', ({ precheck }) => !precheck ? '沒有' : precheck.pass ? '通過' : '未通過')),
  el('p', {}, '內容量：相對於題目要求，寫得太少或太多。初篩只看格式和關鍵字。'))
}
$('zoom').onclick = event => { if (event.target === $('zoom')) $('zoom').close() }
$('facts').ontoggle = () => { if ($('facts').open && current) facts() }

function render() {
  marks()
  const part = (title, text) => el('section', {}, el('h2', {}, title), text)
  $('facts').open = false
  $('brief').querySelector('summary').replaceChildren(el('span', {}, current.question), el('span', { className: 'open' }))
  $('brief').querySelector('div').replaceChildren(part('規格', current.source), part('判準', current.criteria.replace(/。(?=.)/g, '。\n')))
  $('main').replaceChildren(...current.answers.length ? current.answers.map(({ n }) => build(n)) : [el('p', {}, `還沒有答案。在對話中說「$bench-review 起草 ${suite.suite} ${current.id}」。`)])
  widen()
  for (const area of $('main').querySelectorAll('.reason')) fit(area)
}

$('order').onclick = () => {
  setOrder(!judge)
  localStorage.setItem('order', judge ? 'judge' : 'read')
  $('more').open = false
  if (current) render()
}
$('reload').onclick = async () => {
  $('more').open = false
  if (edits.size && !confirm('放棄所有未保存的修改？')) return
  for (const name of [...edits.keys()]) drop(name)
  for (const store of [open, notes, conflicts]) store.clear()
  await start(current?.id)
}
$('stop').onclick = async () => {
  if (edits.size && !confirm('放棄未保存的修改並結束？')) return
  try { await call('POST', '/api/stop') } catch (error) { return say(error.message) }
  for (const name of [...edits.keys()]) drop(name)
  clearInterval(ping)
  $('main').replaceChildren(el('p', {}, '已結束，可以關閉這一頁。'))
  document.querySelector('header').remove(); $('brief').remove(); delete document.documentElement.dataset.layout
}
addEventListener('click', event => { for (const menu of document.querySelectorAll('.menu[open]')) if (!menu.contains(event.target)) menu.open = false })
addEventListener('keydown', event => {
  if (event.key === 'Escape') for (const menu of document.querySelectorAll('.menu[open]')) menu.open = false
  if ((event.metaKey || event.ctrlKey) && event.key === 's') {
    event.preventDefault()
    // 焦點不在任何一欄時，保存最後改過的那一份。
    const n = Number(document.activeElement.closest('article')?.dataset.n) || touched
    if (n && edits.has(key(n)) && !conflicts.has(key(n))) save(n, 'draft')
    else say('沒有要保存的修改', true)
  }
})
const ping = setInterval(() => { call('POST', '/api/ping').catch(error => say(error.message)) }, 60_000)

async function start(id) {
  try {
    suite = await call('GET', '/api/suite')
    document.title = `${suite.suite} 答案修訂`
    const found = restore()
    await load(id ?? suite.cases[0].id)
    if (found && !id) say(`已恢復 ${found} 份還沒保存的修改`, true)
  } catch (error) { say(error.message) }
}
start()
startPainter()
