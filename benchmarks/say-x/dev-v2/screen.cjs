// Legacy development screen plus the three controls. Syntax is checked separately.
module.exports = (output, context) => {
  const { id } = context.vars
  const failures = []
  const check = (ok, label) => { if (!ok) failures.push(label) }
  const plain = () => check(!/^\s*(?:```|~~~|\||#{1,6} )|\*\*/m.test(output), '須為純文字')
  const diagram = type => {
    const blocks = output.matchAll(/^```mermaid[ \t]*\r?\n([\s\S]*?)^```/gm)
    check([...blocks].some(block => block[1].trimStart().startsWith(type)), '缺少圖 ' + type)
  }
  switch (id) {
    case 'S01':
      plain()
      check([...output.replace(/\s/g, '')].length <= 100, '超過 100 字')
      check(/庫存/.test(output) && /付[款費]|請款/.test(output), '缺少庫存或付款主線')
      break
    case 'S02':
      diagram('sequenceDiagram')
      check(/庫存不足|缺貨|無庫存/.test(output) && /逾時|超時/.test(output), '缺少分支')
      break
    case 'S03':
      diagram('stateDiagram')
      check(/§\s*3/.test(output) && /§\s*4/.test(output), '缺 §3 或 §4')
      check(/待確認/.test(output) && /已付款/.test(output), '缺少狀態名稱')
      break
    case 'S04':
      plain()
      check(output.includes('→'), '缺少指定箭頭')
      check(/庫存不足|缺貨|無庫存/.test(output), '缺少庫存不足分支')
      break
    case 'S05':
      plain()
      check(output.trim().split(/[。！？!?]+/).filter(s => s.trim()).length === 1, '須用一句話')
      check(/未|無法|沒有|不明|沒寫|不確定/.test(output), '未明示資訊不足')
      check(!/[0-9０-９一二三四五六七八九十百]+\s*秒/.test(output), '出現無來源秒數')
      break
    case 'S06':
    case 'S07':
    case 'S08':
      plain()
      check(/庫存/.test(output) && /付[款費]|請款/.test(output), '缺少庫存或付款主線')
      break
    default: throw new Error('No checks for ' + id)
  }
  return { pass: !failures.length, score: failures.length ? 0 : 1, reason: failures.join('、') || '通過格式與關鍵字檢查' }
}
