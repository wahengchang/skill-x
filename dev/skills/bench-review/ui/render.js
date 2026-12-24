// 答案的顯示方式。由上往下找第一個符合的；要支援新的顯示就加一項。
// 答案是不可信文字：每一種都只能輸出跳脫過的內容。
const parse = body => {
  const text = /^```json\s*\n([\s\S]*?)\n```\s*$/.exec(body.trim())?.[1] ?? body
  if (!/^\s*[[{]/.test(text)) return
  try { return JSON.parse(text) } catch { /* 不是 JSON */ }
}
const tree = (value, escape, depth = 0) => {
  if (value === null || typeof value !== 'object') return `<span class="value">${escape(String(value))}</span>`
  if (depth > 8) return `<span class="value">${escape(JSON.stringify(value))}</span>`
  if (Array.isArray(value)) return value.length ? `<ol>${value.map(item => `<li>${tree(item, escape, depth + 1)}</li>`).join('')}</ol>` : '(empty)'
  const rows = Object.entries(value)
  return rows.length ? `<table class="json">${rows.map(([key, item]) => `<tr><th scope="row">${escape(key)}</th><td>${tree(item, escape, depth + 1)}</td></tr>`).join('')}</table>` : '(empty)'
}
const markdown = /^(#{1,6} |```|~~~|[-*+] |\d+\. |> |\|)|\*\*/m

export const RENDERERS = [
  { name: 'json', match: body => parse(body) !== undefined, html: (body, md) => tree(parse(body), md.utils.escapeHtml) },
  // 純文字不經 Markdown 排版，否則樹狀縮排會走樣。
  { name: 'text', match: body => /^[ \t]*[├└│]/m.test(body) && !body.includes('```') || !markdown.test(body), html: (body, md) => `<p class="plain">${md.utils.escapeHtml(body)}</p>` },
  { name: 'markdown', match: () => true, html: (body, md) => md.render(body) },
]
export const rendererFor = body => RENDERERS.find(({ match }) => match(body))

// 不輸出 HTML、不載入圖片、連結只顯示文字；mermaid 交給頁面另外畫。
export function configure(md) {
  const { escapeHtml } = md.utils, { rules } = md.renderer, { fence } = rules
  rules.image = (tokens, i) => escapeHtml(`[Image: ${tokens[i].content}]`)
  rules.link_open = () => ''
  rules.link_close = (tokens, i) => {
    let open = i
    while (open > 0 && tokens[open].type !== 'link_open') open--
    return escapeHtml(` (${tokens[open].attrGet('href') ?? ''})`)
  }
  rules.fence = (tokens, i, ...rest) => tokens[i].info.trim() === 'mermaid' ? `<figure data-code="${escapeHtml(tokens[i].content)}"></figure>` : fence(tokens, i, ...rest)
  return md
}
