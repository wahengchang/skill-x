// Versioned post-run analysis. Never mutate the frozen review or sample.
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {json,read,root,sha,verify,samples} from './core.mjs'

export function decision({id,checked,review:v}) {
  if(!checked||v.status!=='assessed') return {pass:null,reason:'未評'}
  const {syntax,chars,screen}=checked
  // Only structural signals are gates. Keyword heuristics never decide quality.
  const violations=screen.reason.split('、').filter(reason=>
    ['須為純文字','超過 100 字','缺少指定箭頭','須用一句話'].includes(reason))
  if(!['S02','S03'].includes(id)&&syntax.length) violations.push('不符無圖限制')
  if(id==='S01'&&chars>100&&!violations.includes('超過 100 字')) violations.push('超過 100 字')
  if(!v.media||v.syntax===false||violations.length) return {pass:false,reason:violations.join('、')||'形式或語法未過'}
  if(!v.facts||!v.task||v.C!==2||v.U<1||v.H!==2||v.D!==2||v.arrows==='fail')
    return {pass:false,reason:'內容未過'}
  if(v.tail||v.arrows==='unknown') return {pass:null,reason:'待裁決'}
  return {pass:true,reason:'通過'}
}

const count=(rows,fn)=>rows.filter(fn).length
const tally=rows=>[true,false,null].map(p=>count(rows,r=>decision(r).pass===p))
const noFallback=r=>!r.generation?.metadata_fallback&&!r.judge?.metadata_fallback
const range=nums=>nums.length?[Math.min(...nums),Math.max(...nums)]:null
export function audit(result) {
  verify()
  assert.equal(result.frozen,sha(read('freeze.json')))
  const dev=result.rows.filter(r=>r.key.startsWith('S'))
  const cal=result.rows.filter(r=>r.key.startsWith('K'))
  const calls=result.rows.flatMap(r=>['generation','judge'].filter(k=>r[k]).map(k=>({
    stage:k==='generation'?'generation':r.key.startsWith('S')?'devJudge':'calJudge',
    key:r.key,input:r[k].usage.input_tokens,cached:r[k].usage.cached_input_tokens,
    fallback:r[k].metadata_fallback})))
  const flagged=calls.filter(c=>c.fallback)
  const inputs=calls=>calls.map(c=>c.input).filter(Number.isFinite)
  const high=flagged.filter(c=>c.input>140000)
  const low=flagged.filter(c=>Number.isFinite(c.input)&&c.input<10000)
  const highShare=stage=>{
    const data=calls.filter(c=>c.stage===stage)
    if(!data.length||inputs(data).length!==data.length) return null
    const sum=xs=>inputs(xs).reduce((a,b)=>a+b,0)
    return [sum(high.filter(c=>c.stage===stage)),sum(data)]
  }
  const calibration=rows=>{
    const mismatches={}
    for(const s of samples) {
      const row=rows.find(r=>r.key===s.id)
      if(!row)continue
      const v=row.review
      const actual={screen:row.checked?.screen.pass,format:v.format,arrows:v.arrows,
        syntax:row.checked?.syntax.length?row.checked.syntax.every(x=>x.pass):null,
        content:v.arrows==='unknown'?null:v.content}
      for(const [k,expected] of Object.entries(s.expected)){
        if(actual[k]!==expected)(mismatches[k]??=[]).push(s.id)
      }
    }
    return {n:rows.length,mismatches}
  }
  return {version:'audit@1',decisions:dev.map(r=>({key:r.key,...decision(r)})),
    all:tally(dev),withoutFallback:tally(dev.filter(noFallback)),
    calibration:calibration(cal),cleanCalibration:calibration(cal.filter(noFallback)),
    calls:calls.length,unflaggedRange:range(inputs(calls.filter(c=>!c.fallback))),
    flagged:flagged.length,zeroCache:count(flagged,c=>c.cached===0),
    lowRange:range(inputs(low)),high,low,
    devJudgeHigh:highShare('devJudge'),calJudgeHigh:highShare('calJudge')}
}
if(process.argv[1]===resolve(root,'audit.mjs')) {
  const run=process.argv[2]
  if(run) assert(/^[a-z0-9][a-z0-9-]{0,60}$/.test(run))
  const data=json(run?'../runs/'+run+'/summary.json':'../reports/baseline-02.json')
  console.log(JSON.stringify(audit(data),null,2))
}
