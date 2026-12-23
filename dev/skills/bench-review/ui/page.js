// 各頁共用：建立元素、Markdown，以及隔離繪製的圖表。
import MarkdownIt from '/markdown-it.mjs'
import { configure } from '/render.js'

export const md = configure(new MarkdownIt({ html: false, linkify: false }))

export const $ = id => document.getElementById(id)
export const el = (tag, props = {}, ...children) => {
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
export function startPainter() {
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
const WORDS = { drawing: 'Drawing diagram…', broken: 'This diagram has a syntax error and cannot be shown.', enlarge: 'Enlarge diagram', diagram: 'Diagram', close: 'Close' }
export async function draw(figure, words = WORDS) {
  const { code } = figure.dataset
  figure.append(el('p', { className: 'drawing' }, words.drawing))
  const { svg, width, error } = await paint(code)
  if (error) return figure.replaceChildren(el('p', { className: 'note' }, words.broken), el('pre', {}, `${error}\n\n${code}`))
  const image = () => el('img', { src: 'data:image/svg+xml,' + encodeURIComponent(svg), alt: words.diagram, width })
  figure.replaceChildren(el('button', { type: 'button', title: words.enlarge, 'aria-label': words.enlarge, onclick: () => {
    const big = image()
    big.width = Math.max(width * 1.35, 900)
    $('zoom').replaceChildren(el('button', { type: 'button', 'aria-label': words.close, title: words.close, onclick: () => $('zoom').close() }, '✕'), big)
    $('zoom').showModal()
  } }, image()))
}
