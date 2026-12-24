import { CHOICES, sameFeedback, TAGS, TARGETS, tidyFeedback } from '/pair-terms.js'
import { $, draw, el, md } from '/page.js'
import { rendererFor } from '/render.js'
import { safeStorage } from '/store.js'

const WORDS = { drawing: '正在畫圖…', broken: '這張圖的語法有誤，無法顯示。以下是原文。', enlarge: '放大', diagram: '圖', close: '關閉' }
// 換題後短暫不收票，連點的第二下才不會落在新的一題。
const SETTLE_MS = 500
const session = safeStorage(() => sessionStorage), local = safeStorage(() => localStorage)
// 密碼讀完就從網址拿掉，重新整理時改從這個分頁的暫存取得。
let token = location.hash.slice(1)
if (token) { session.set('token', token); history.replaceState(null, '', '/') } else token = session.get('token') ?? ''

let state, at, busy = false, opened = 0, target = 'overall'
const memory = new Map() // 還沒送出的評語：題號 → { feedback, rev }，瀏覽器不能暫存時仍留在這一頁

async function call(method, path, data) {
  let response, result
  try {
    response = await fetch(path, { method, signal: AbortSignal.timeout(15_000), headers: { 'X-Token': token, ...(data && { 'Content-Type': 'application/json' }) }, body: data && JSON.stringify(data) })
    result = await response.json()
  } catch { throw Object.assign(new Error('連不上本機服務，可能已停止。請重新執行開啟指令。'), { offline: true }) }
  if (response.ok) return result
  const message = response.status === 403 ? '這個頁面的連線已失效，請重新執行開啟指令。' : response.status === 500 ? '本機檔案讀寫失敗。' : result.error
  throw Object.assign(new Error(message), { data: result })
}
const say = (text, bad = false) => { $('note').textContent = text; $('note').classList.toggle('bad', bad) }

const slot = id => `pairs/${state.round}/${id}`
const vote = id => state.votes[id]
function draftOf(id) {
  if (!memory.has(id)) {
    try { const kept = JSON.parse(local.get(slot(id))); if (kept) memory.set(id, { feedback: tidyFeedback(kept.feedback), rev: kept.rev }) } catch { /* 壞掉的暫存當作沒有 */ }
  }
  const draft = memory.get(id)
  if (draft && (state.result || sameFeedback(draft.feedback, vote(id)?.feedback))) return drop(id)
  return draft
}
function drop(id) { memory.delete(id); local.remove(slot(id)) }
const feedbackOf = id => draftOf(id)?.feedback ?? vote(id)?.feedback ?? {}
function edit(patch) {
  // 記下是看著哪一版寫的；別的分頁先改過時，送出會被擋下而不是蓋掉。
  const rev = draftOf(at)?.rev ?? vote(at)?.rev ?? 0, now = feedbackOf(at)
  const draft = { feedback: { ...now, [target]: { ...now[target], ...patch } }, rev }
  memory.set(at, draft)
  if (!local.set(slot(at), JSON.stringify(draft))) say('這個瀏覽器不能暫存評語，重新整理前請先投票。', true)
  drawFeedback()
}

function drawFeedback() {
  const all = feedbackOf(at), own = all[target] ?? {}, tidy = tidyFeedback(all)
  $('targets').replaceChildren(...Object.entries(TARGETS).map(([key, label]) => el('button', { type: 'button', className: tidy[key] ? 'has' : '', 'aria-pressed': key === target, onclick: () => { target = key; drawFeedback(); $('targets').querySelector('[aria-pressed=true]').focus() } }, label)))
  $('tags').replaceChildren(...Object.entries(TAGS).map(([key, label]) => {
    const on = own.tags?.includes(key) ?? false
    return el('button', { type: 'button', 'aria-pressed': on, disabled: !!state.result, onclick: () => {
      edit({ tags: on ? own.tags.filter(tag => tag !== key) : [...own.tags ?? [], key] })
      $('tags').children[Object.keys(TAGS).indexOf(key)].focus()
    } }, label)
  }))
  // 正在輸入時不動它，否則剛打的空白會被去掉。
  if (document.activeElement !== $('comment')) $('comment').value = own.comment ?? ''
  $('comment').readOnly = !!state.result
  $('comment').placeholder = state.result ? '沒有評語' : target === 'overall' ? '對整題的評語' : `對 ${target} 的評語`
  $('filled').textContent = Object.keys(tidy).map(key => TARGETS[key]).join('、')
  $('keep').hidden = !vote(at) || !draftOf(at)
}

function controls() {
  const locked = busy || !!state.result || Date.now() - opened < SETTLE_MS
  $('choices').replaceChildren(...$('choices').childNodes.length ? $('choices').childNodes : Object.entries(CHOICES).map(([key, label]) => el('button', { type: 'button', value: key, onclick: event => {
    if (event.detail < 2) send(key) // 連點只算第一下
  } }, label)))
  for (const button of $('choices').children) {
    button.disabled = locked
    button.setAttribute('aria-pressed', vote(at)?.choice === button.value)
  }
  $('choices').hidden = !!state.result
  $('show').hidden = !state.result
  $('keep').disabled = locked
  $('feedback').disabled = busy
  const here = state.cases.findIndex(item => item.id === at)
  $('prev').disabled = busy || here <= 0
  $('next').disabled = busy || here === state.cases.length - 1
  $('pick').disabled = busy
}

function look(side) {
  document.body.dataset.side = side
  for (const button of $('sides').children) button.setAttribute('aria-pressed', button.value === side)
}

const nameOf = item => item.title || item.question.split('\n')[0].slice(0, 60)
function drawFrame() {
  const item = state.cases.find(item => item.id === at), count = Object.keys(state.votes).length, mine = vote(at)?.choice
  $('pick').replaceChildren(...state.cases.map((item, i) => el('option', { value: item.id, selected: item.id === at }, `${vote(item.id) ? '✓' : '　'} ${i + 1}. ${nameOf(item)}`)))
  $('mode').textContent = item.mode
  $('progress').textContent = state.result ? '已揭曉' : `已選 ${count} / ${state.cases.length}`
  $('title').textContent = item.question
  for (const article of $('pairs').children) {
    const { side } = article.dataset, about = state.result?.sides[at][side]
    article.classList.toggle('picked', mine === side)
    article.querySelector('.who').textContent = about ? `${about.name}　${about.model}` : ''
  }
  drawFeedback()
  controls()
  if (state.result) say(`這題選了「${CHOICES[mine]}」。`)
}

async function show(id, moved) {
  const pair = await call('GET', '/api/pair?id=' + encodeURIComponent(id))
  at = id
  opened = Date.now()
  target = 'overall'
  session.set('at', `${state.round}/${id}`)
  $('ask').open = false
  $('ask').classList.toggle('bare', !pair.source)
  $('source').textContent = pair.source
  $('pairs').replaceChildren(...Object.entries(pair.answers).map(([side, body]) => {
    const text = el('div', { className: 'text doc', tabIndex: 0, role: 'region', 'aria-label': `答案 ${side}` })
    text.innerHTML = rendererFor(body).html(body, md)
    const article = el('article', {}, el('h2', {}, el('b', {}, side), el('span', { className: 'who' })), text)
    article.dataset.side = side
    return article
  }))
  look('A')
  if (Object.keys(tidyFeedback(feedbackOf(id))).length) $('more').open = true // 否則維持使用者上次的開合
  say(state.result ? '' : vote(id) ? '已存，可以改選。' : Object.keys(state.votes).length === state.cases.length - 1 ? '最後一題，選完就揭曉，之後不能再改。' : '點一下就會存檔並換到下一題。')
  drawFrame()
  setTimeout(controls, SETTLE_MS + 20)
  if (moved) $('title').focus({ preventScroll: true })
  document.querySelectorAll('figure[data-code]').forEach(figure => draw(figure, WORDS))
}
async function go(id, moved) {
  try { await show(id, moved) } catch (error) { say(error.message, true) }
}

async function send(choice, stay) {
  if (busy || state.result || Date.now() - opened < SETTLE_MS) return
  const id = at, draft = draftOf(id)
  busy = true
  controls()
  say('正在存檔…')
  try {
    Object.assign(state, await call('PUT', '/api/vote', { round: state.round, id, choice, rev: draft?.rev ?? vote(id)?.rev ?? 0, feedback: tidyFeedback(feedbackOf(id)) }))
    drop(id)
  } catch (error) {
    busy = false
    const { data } = error
    if (data?.votes) {
      Object.assign(state, { votes: data.votes, result: data.result })
      const kept = memory.get(id)
      if (kept && !state.result) { kept.rev = vote(id)?.rev ?? 0; local.set(slot(id), JSON.stringify(kept)) }
      drawFrame()
      return say(state.result ? '已在別的分頁揭曉，這次沒有寫入。' : `別的分頁已把這題選為「${CHOICES[vote(id)?.choice]}」，這次沒有寫入。${kept ? '你寫的評語還在。' : ''}要改的話請再選一次。`, true)
    }
    controls()
    return say(`「${CHOICES[choice]}」還沒存到。${error.message}${draft ? '你寫的評語還在。' : ''}`, true)
  }
  busy = false
  drawFrame()
  if (state.result) { results(); return }
  if (stay) return say('評語已更新。')
  const here = state.cases.findIndex(item => item.id === id)
  const next = [...state.cases.slice(here + 1), ...state.cases.slice(0, here)].find(item => !vote(item.id))
  // 票已經存好；下一題讀不到時留在原地說明，不當成沒存到。
  try { await show(next.id, true) } catch (error) { say('這題已存好，但下一題打不開。' + error.message, true) }
}

function results() {
  const { totals, tie, neither, sides } = state.result
  const count = (label, votes) => el('div', {}, el('dt', {}, label), el('dd', {}, String(votes)))
  $('result').replaceChildren(
    el('button', { type: 'button', className: 'shut', 'aria-label': '關閉', onclick: () => $('result').close() }, '✕'),
    el('h2', {}, '結果'),
    el('dl', {}, ...totals.map(({ name, votes }) => count(name, votes)), count(CHOICES.tie, tie), count(CHOICES.neither, neither)),
    el('div', { className: 'rows' }, ...state.cases.map((item, i) => {
      const { choice } = vote(item.id)
      return el('button', { type: 'button', onclick: () => { $('result').close(); go(item.id, true) } },
        el('b', {}, `${i + 1}. ${nameOf(item)}`), el('strong', {}, sides[item.id][choice] ? `${CHOICES[choice]}：${sides[item.id][choice].name}` : CHOICES[choice]),
        ...['A', 'B'].map(side => el('span', {}, `${side}　${sides[item.id][side].name}　${sides[item.id][side].model}`)))
    })))
  if (!$('result').open) $('result').showModal()
}

$('sides').append(...['A', 'B'].map(side => el('button', { type: 'button', value: side, onclick: () => look(side) }, `答案 ${side}`)))
$('comment').oninput = () => edit({ comment: $('comment').value })
$('keep').onclick = () => send(vote(at).choice, true)
$('show').onclick = results
$('pick').onchange = () => go($('pick').value, true)
const step = by => go(state.cases[state.cases.findIndex(item => item.id === at) + by].id, true)
$('prev').onclick = () => step(-1)
$('next').onclick = () => step(1)
// 按住 Enter 不會連續投票。
$('bar').onkeydown = event => { if (event.repeat) event.preventDefault() }
$('ask').querySelector('summary').onclick = event => { if ($('ask').classList.contains('bare')) event.preventDefault() }
for (const dialog of document.querySelectorAll('dialog')) dialog.onclick = event => { if (event.target === dialog) dialog.close() }

try {
  state = await call('GET', '/api/pairs')
  if (state.title) document.title = state.title
  const last = state.cases.find(item => `${state.round}/${item.id}` === session.get('at'))
  await show((last ?? state.cases.find(item => !vote(item.id)) ?? state.cases[0]).id)
  if (state.result) results()
} catch (error) { say(error.message, true) }
