// 列表頁：左邊選題組，右邊看題目和每份的分數。overview 不碰畫面，因此可以直接測試。
export const STATES = { done: 'approved', dirty: 'unsaved', wrong: 'invalid', stale: 'to recheck' }
const stateOf = answer => answer.wrong ? 'wrong' : answer.stale ? 'stale' : answer.status === 'confirmed' ? 'done' : ''
const finished = row => row.states.length > 0 && row.states.every(state => state === 'done')

// dirty(suite, id, n) 回答這份答案有沒有未保存的修改。
export function overview(suites, dirty = () => false) {
  const sections = suites.map(({ suite, error, cases = [] }) => {
    const rows = cases.map(({ id, question, answers }) => ({ id, question, scores: answers.map(answer => answer.score ?? null),
      states: answers.map(answer => dirty(suite, id, answer.n) ? 'dirty' : stateOf(answer)) }))
    const states = rows.flatMap(row => row.states)
    return { suite, error, rows, total: states.length, done: states.filter(state => state === 'done').length,
      counts: Object.fromEntries(Object.entries(FILTERS).map(([name, { keep }]) => [name, rows.filter(keep).length])) }
  })
  const sum = name => sections.reduce((all, section) => all + section[name], 0)
  return { sections, total: sum('total'), done: sum('done') }
}
export const FILTERS = {
  all: { label: 'All', keep: () => true },
  todo: { label: 'To do', keep: row => !finished(row), empty: '✓ All done' },
  recheck: { label: 'Re-check', keep: row => row.states.includes('stale'), empty: 'Nothing to re-check' },
}
// 目前題組評完後，下一個還有工作的題組和題目。
export function nextSuite({ sections }, name) {
  const at = sections.findIndex(section => section.suite === name)
  const found = [...sections.slice(at + 1), ...sections.slice(0, Math.max(at, 0))].find(section => section.suite !== name && section.counts.todo)
  return found && { suite: found.suite, id: found.rows.find(FILTERS.todo.keep).id }
}

export const describe = states => {
  const count = name => states.filter(state => state === name).length
  return [`${count('done')}/${states.length} approved`, ...['dirty', 'wrong', 'stale'].filter(count).map(name => `${count(name)} ${STATES[name]}`)].join(', ')
}

// 表格裡的一格。分數只在定稿後顯示；收起舊分數時只看得到狀態。
export function cell(state, score, hide) {
  if (state === 'done') return hide ? '✓' : String(score)
  return { dirty: '●', wrong: '!', stale: hide || score == null ? '↻' : `${score} ↻` }[state] ?? '–'
}
const LEGEND = [['done', hide => hide ? '✓ approved' : 'Number = approved score'], ['', () => '– not approved yet'], ['dirty', () => '● unsaved'], ['stale', () => '↻ approve again'], ['wrong', () => '! invalid file']]

export function drawList(root, el, { sections, done, total }, { suite, filter, hide }, { select, choose }) {
  const at = sections.find(section => section.suite === suite) ?? sections[0]
  const alert = ({ error, rows }) => error || rows.some(({ states }) => states.some(state => ['dirty', 'wrong', 'stale'].includes(state)))
  const side = el('aside', {}, el('h1', {}, 'Review'), el('p', {}, `${done} / ${total} approved`),
    el('div', { role: 'group', 'aria-label': 'Question sets' }, ...sections.map(section => el('button', { type: 'button', 'aria-pressed': section === at, onclick: () => select(section.suite) },
      el('span', { className: 'name', title: section.suite }, section.suite), alert(section) && el('i', { className: 'alert', title: section.error ? 'Cannot open' : 'Has unsaved, invalid or outdated answers' }),
      el('span', {}, section.error ? '' : `${section.done}/${section.total}`)))))
  const pane = el('section', { className: 'pane' })
  if (!at) pane.append(el('p', { className: 'none' }, 'No answers to review yet.'))
  else if (at.error) pane.append(el('h2', {}, at.suite), el('p', { className: 'note' }, `Cannot open: ${at.error}`))
  else {
    const rows = at.rows.filter(FILTERS[filter].keep), columns = Math.max(0, ...at.rows.map(({ states }) => states.length))
    const slots = Array.from({ length: columns }, (_, i) => i), used = new Set(rows.flatMap(({ states }) => states))
    const grid = el('div', { className: 'grid' },
      el('div', { className: 'head', 'aria-hidden': 'true' }, el('span', {}), el('span', {}, 'Question'), ...slots.map(i => el('span', { className: 'cell' }, `#${i + 1}`)), el('span', {})),
      ...rows.map(({ id, question, states, scores }) => el('a', { href: `#/${at.suite}/${id}`, title: question, 'aria-label': `${id}, ${question}, ${describe(states)}` },
        el('b', {}, id), el('span', { className: 'ask' }, question),
        ...slots.map(i => el('span', { className: `cell ${states[i] ?? ''}` }, i < states.length ? cell(states[i], scores[i], hide) : '')), el('span', { className: 'go-in' }, '→'))))
    grid.style.setProperty('--answers', columns)
    pane.append(el('h2', {}, at.suite),
      el('div', { className: 'filters', role: 'group', 'aria-label': 'Filter' }, ...Object.entries(FILTERS).map(([name, { label }]) =>
        el('button', { type: 'button', 'aria-pressed': name === filter, onclick: () => choose(name) }, name === 'all' ? label : `${label} ${at.counts[name]}`))),
      rows.length ? grid : el('p', { className: 'none' }, FILTERS[filter].empty ?? 'No questions yet.'),
      rows.length ? el('p', { className: 'legend' }, LEGEND.filter(([state]) => used.has(state)).map(([, text]) => text(hide)).join('\u2003')) : '')
  }
  root.replaceChildren(side, pane)
  return at?.suite
}
