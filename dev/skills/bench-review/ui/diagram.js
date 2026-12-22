// 在隔離的 iframe 內執行。只收圖表文字，只回傳 SVG 文字或錯誤。
const line = '#7f8a9b', ink = '#d3d8e0', box = '#262c37'
mermaid.initialize({
  startOnLoad: false, securityLevel: 'strict', theme: 'base', htmlLabels: false,
  fontFamily: '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif',
  flowchart: { htmlLabels: false }, state: { nodeSpacing: 110, rankSpacing: 50 }, sequence: { mirrorActors: false, width: 110, actorMargin: 24, height: 44, diagramMarginX: 4, messageMargin: 28 },
  themeVariables: {
    darkMode: true, background: '#14171d', primaryColor: box, primaryTextColor: ink, primaryBorderColor: line,
    secondaryColor: '#2d3440', tertiaryColor: '#1b1f27', lineColor: line, textColor: ink, noteBkgColor: '#3a3422',
    noteTextColor: '#ecdcb4', noteBorderColor: '#8a7540', labelBoxBkgColor: box, labelBoxBorderColor: line,
    signalColor: '#a9b4c5', signalTextColor: ink, labelTextColor: ink, loopTextColor: ink, activationBkgColor: '#2d3440',
  },
})
let queue = Promise.resolve(), count = 0
addEventListener('message', ({ source, data }) => {
  if (source !== parent) return
  queue = queue.then(async () => {
    const id = 'd' + ++count
    try {
      const { svg } = await mermaid.render(id, data.code)
      const holder = document.createElement('div')
      holder.innerHTML = svg
      const node = holder.querySelector('svg')
      const [, , width, height] = node.getAttribute('viewBox').split(/[ ,]+/).map(Number)
      node.setAttribute('width', width)
      node.setAttribute('height', height)
      node.removeAttribute('style')
      parent.postMessage({ key: data.key, svg: new XMLSerializer().serializeToString(node), width }, '*')
    } catch (error) {
      parent.postMessage({ key: data.key, error: String(error?.message ?? error).split('\n').slice(0, 4).join('\n') }, '*')
    }
    document.querySelectorAll('body > div').forEach(node => node.remove())
  })
})
parent.postMessage({ ready: true }, '*')
