import {resolve} from 'node:path'
import {cases,json,read,samples,sha,root,verify} from './core.mjs'
import assert from 'node:assert/strict'
import {decision} from './audit.mjs'

const show=v=>v===true?'過':v===false?'未過':v??'—'
const count=(rows,fn)=>rows.filter(fn).length
const total=nums=>nums.some(v=>v==null)?'未知':+nums.reduce((a,b)=>a+b,0).toFixed(3)
const range=nums=>nums.length?Math.min(...nums)+'–'+Math.max(...nums):'—'
const axes=r=>r.score===null?'—':[r.C,r.U,r.H,r.D].join('/')+' = '+r.score
const clean=s=>s.replaceAll('|','｜').replace(/\s+/g,' ').replace(/[<>]/g,c=>c==='<'?'＜':'＞')
const metrics=call=>call?[call.seconds,...Object.values(call.usage)].map(show).join(' / '):'—'
const syntax=r=>r.checked?.syntax.length?r.checked.syntax.every(x=>x.pass):null
export function comparison(row,sample) {
  const actual={screen:row.checked?.screen.pass,syntax:syntax(row),arrows:row.review.arrows,
    content:row.review.arrows==='unknown'?null:row.review.content,format:row.review.format}
  return Object.keys(sample.expected).filter(k=>actual[k]!==sample.expected[k])
}
export function tables(result) {
  verify()
  assert.equal(result.frozen,sha(read('freeze.json')))
  const dev=result.rows.filter(r=>r.key.startsWith('S'))
  const cal=result.rows.filter(r=>r.key.startsWith('K'))
  assert.deepEqual(dev.map(x=>x.key),Object.keys(cases).flatMap(id=>[1,2,3].map(i=>id+'-'+i)))
  assert.deepEqual(cal.map(x=>x.key),samples.map(x=>x.id))
  const lines=[]
  const line=s=>lines.push(s)
  function table(headers,rows) {
    line('')
    line('| '+headers.join(' | ')+' |')
    line('| '+headers.map(()=>'---').join(' | ')+' |')
    for (const row of rows) line('| '+row.map(v=>clean(String(show(v)))).join(' | ')+' |')
    line('')
  }
  line('## 每題變動')
  line('')
  line('三次依序列出機評原分，滿分 8。篇幅為非空白碼點。末兩欄依序為過／未過／待判。原判納入 S08-2，保守統計將其判為純文字違規。所有機評另待人評。')
  table(['題號','三次原分','分數範圍','篇幅範圍','生成秒數範圍','凍結原判','保守判定'],Object.keys(cases).map(id=>{
    const rows=dev.filter(r=>r.id===id)
    const scores=rows.map(r=>r.review.score)
    return [id,scores.map(show).join('、'),range(scores.filter(Number.isFinite)),range(rows.flatMap(r=>r.checked?[r.checked.chars]:[])),
      range(rows.flatMap(r=>r.generation?[r.generation.seconds]:[])),[true,false,null].map(p=>count(rows,r=>r.review.pass===p)).join('／'),
      [true,false,null].map(p=>count(rows,r=>decision(r).pass===p)).join('／')]
  }))
  line('## 作答與判讀')
  line('')
  line('C 正確性、U 可理解性、H 交接、D 深度適配。初篩只作診斷。「—」代表不適用或無結果。箭頭另見逐次 JSON 的 graph_reason。')
  table(['作答','字數','初篩','解析','箭頭','C/U/H/D','原判','保守','原因或證據'],dev.map(r=>{
    const v=r.review
    const notes=[r.answer_error,v.error,r.checked&&!r.checked.screen.pass?r.checked.screen.reason:null,
      syntax(r)===false?'語法錯誤':null,v.tail?'結尾待裁決':null,v.reason].filter(Boolean)
    return [r.key,r.checked?.chars,r.checked?.screen.pass,syntax(r),v.arrows,axes(v),v.pass,decision(r).pass,notes.join('。')]
  }))
  line('## 用量與錯誤')
  line('')
  line('每格依序為秒、輸入、快取讀、快取寫、輸出、推理 token。快取讀與推理是子項，不重複加總。累計秒數含平行工作，不能當牆鐘時間。費用未知。')
  line('合計照錄異常用量。逾 14 萬輸入的會話占開發評審輸入 53.6%、校準評審輸入 69.1%，詳見上方敏感性分析。')
  const batch=(rows,stage)=>{
    const calls=rows.map(r=>r[stage]).filter(Boolean)
    if (!calls.length) return '—'
    return [total(calls.map(c=>c.seconds)),...Object.keys(calls[0].usage).map(k=>total(calls.map(c=>c.usage[k])))].join(' / ')
  }
  table(['作答','生成','評審'],[...dev.map(r=>[r.key,metrics(r.generation),metrics(r.judge)]),
    ['開發合計',batch(dev,'generation'),batch(dev,'judge')],['校準合計','—',batch(cal,'judge')]])
  table(['組別','樣本','生成無可用回應','評審錯誤','檢查器錯誤','已評','CLI 診斷數'],[['開發',dev],['校準',cal]].map(([group,rows])=>[
    group,rows.length,group==='開發'?count(rows,r=>r.answer_error):'—',count(rows,r=>r.review.status==='error'),
    count(rows,r=>r.review.error==='verifier_error'),count(rows,r=>r.review.status==='assessed'),
    total(rows.map(r=>(r.judge?.diagnostics??0)+(r.generation?.diagnostics??0)))]))
  line('## 校準對照')
  line('')
  line('K 為事前自製樣本，排除於開發成績。內容欄為預期／機評。差異逐欄對照初篩、解析、箭頭、內容及形式，未取得判斷也列出。形式欄按機評 format 記，程式另判語法。')
  table(['鍵','題號','示範','初篩','解析','箭頭','C/U/H/D','內容','差異','判讀'],cal.map((r,i)=>{
    const s=samples[i],v=r.review
    return [r.key,r.id,s.tier,r.checked?.screen.pass,syntax(r),v.arrows,axes(v),
      [s.expected.content,v.arrows==='unknown'?null:v.content].map(show).join('／'),
      comparison(r,s).join('、')||'無',v.reason??v.error]
  }))
  return lines.join('\n')
}
if (process.argv[1]===resolve(root,'tables.mjs')) process.stdout.write(tables(json('../reports/baseline-02.json')))
