// W1 校準只評既有原答。管理資料留在本機，唯一送進 CLI 的文字由 managedJudge 建立。
import assert from 'node:assert/strict'
import {lstatSync, readFileSync, readdirSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {Suite, eligible} from '../../dev/skills/bench-review/scripts/suite.mjs'
import {validateReview} from '../../dev/skills/bench-review/scripts/review.mjs'
import {checkConfig, checkRecord, hash, lockProtocol, plan} from './packets.mjs'
import {managedJudge} from './management.mjs'
import {parse} from './evaluate.mjs'
import {startRun} from './live.mjs'

const digest = data=>hash(JSON.stringify(data))
const load = (out,name)=>JSON.parse(readFileSync(join(out,name+'.json'),'utf8'))
const save = (out,name,data)=>writeFileSync(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
const label = n=>'W1-'+n+'-audit'

function inputs() {
  lockProtocol()
  const suite=new Suite(resolve(import.meta.dirname,'../..'),'score-x-topics')
  const [ticket]=suite.ready({caseId:'W1'})
  assert.deepEqual(ticket.references.map(r=>r.n),[1,2,3],'W1 須有第 1、2、3 份有效定稿')
  const item=suite.case('W1')
  const judge=managedJudge(item,suite.read('rubric.md'))
  const answers=ticket.references.map(({n,approval})=>{
    const a=suite.answer(item,n)
    assert(eligible(a) && a.meta.approval_hash===approval,'W1 定稿已變更')
    return {...a,prompt:judge(a.body)}
  })
  assert.deepEqual(suite.ready({caseId:'W1'}),[ticket],'建立校準輸入時題庫有變')
  const files=answers.map(({n,hash:fileHash,body,prompt})=>({n,fileHash,answerHash:hash(body),promptHash:hash(prompt)}))
  return {manifest:{ticket,files,protocol:digest(plan)},item,answers}
}

function reviewsFor(ticket,answers,config,records) {
  const {suite,id,version}=ticket
  const history=[]
  let earliest=Date.parse(config.started)
  for(const [i,{n,body,prompt}] of answers.entries()) {
    const raw=records[i]
    checkRecord(raw,plan.judge,prompt,earliest)
    earliest=Date.parse(raw.finished)
    const {score,reason}=parse(raw.body)
    // 同一道題有三份不同原答，各有自己的 runId。
    const runId=config.runId+'/'+n
    const review=validateReview([ticket],{suite,id,version,runId,body},{
      suite,id,version,runId,reviewId:runId+'/audit',answerHash:hash(body),rater:raw.model,score,reason
    },history)
    history.push({...review,n,recordHash:digest(raw)})
  }
  return history
}

function compare(answers,reviews) {
  const rows=answers.map(({n,meta},i)=>{
    const {score,reason}=reviews[i]
    return {n,suggested:meta.ai_score??null,human:meta.score,humanReason:meta.reason,
      blind:score,blindReason:reason,delta:score-meta.score}
  })
  return {rows,exact:rows.filter(r=>r.delta===0).length,mae:rows.reduce((sum,r)=>sum+Math.abs(r.delta),0)/rows.length}
}

async function calibrate(out,live) {
  const {manifest,item,answers}=inputs()
  const {config,call}=live ? startRun(out) : {config:load(out,'config')}
  checkConfig(config)
  assert(typeof config.runId==='string' && config.runId.trim())
  const snapshot={...manifest,configHash:digest(config)}
  if(live) save(out,'calibration',snapshot)
  const records=[]
  const expected=['config','calibration',...answers.map(a=>label(a.n))]
  function checkFiles(names) {
    assert.deepEqual(readdirSync(out).sort(),names.map(name=>name+'.json').sort(),'校準紀錄有缺件或其他檔案')
  }
  function checkCurrent() {
    assert.deepEqual(inputs().manifest,manifest,'W1 校準資料已變更')
    assert.deepEqual(load(out,'config'),config,'執行設定已變更')
    assert.deepEqual(load(out,'calibration'),snapshot,'校準清單不符')
    for(const [i,row] of records.entries())
      assert.deepEqual(load(out,label(answers[i].n)),row,'評審紀錄已變更')
  }
  checkCurrent()
  for(const {n,prompt} of answers) {
    const body=live && await call(out,label(n),'audit',prompt)
    const raw=load(out,label(n))
    if(live) assert.equal(raw.body,body,'評審原文已變更')
    records.push(raw)
    if(live) checkCurrent()
  }
  // 先讀齊三份原始回覆，全部通過同一套檢查才對照。
  if(live) checkFiles(expected)
  const reviews=reviewsFor(manifest.ticket,answers,config,records)
  if(live) save(out,'reviews',reviews)
  assert.deepEqual(load(out,'reviews'),reviews,'評閱與原始紀錄不符')
  checkCurrent()
  const summary=compare(answers,reviews)
  if(live) save(out,'comparison',summary)
  assert.deepEqual(load(out,'comparison'),summary,'對照與評閱不符')
  checkFiles([...expected,'reviews','comparison'])
  return {summary,item,answers}
}

function readCopy(root) {
  const copy=new Suite(root,'w1-human')
  const cases=copy.cases()
  assert(cases.length===1 && cases[0].id==='W1','副本須只有 W1')
  const [item]=cases
  assert.deepEqual(readdirSync(copy.inside('answers')),['W1'],'副本答案目錄不符')
  assert.deepEqual(readdirSync(copy.inside('answers/W1')).sort(),['1.md','2.md','3.md'],'W1 副本須有第 1、2、3 份')
  const answers=copy.answers(item)
  for(const {n,broken,problems,meta} of answers) {
    assert(!broken && !problems.length && meta.status==='draft' && meta.ai_score===null &&
      isDeepStrictEqual(Object.keys(meta).sort(),['ai_score','reason','score','status']),`W1 第 ${n} 份副本檔頭或內容無效`)
  }
  return {item,answers}
}

async function rescore(out,root) {
  // 在整批離線重驗前後讀取副本。連未完成的答案也要核對，且不在錯誤訊息印出歷史紀錄。
  const copy=readCopy(root)
  const {summary,item,answers}=await calibrate(out,false).catch(()=>{
    throw new Error('W1 原題庫或校準批次重驗失敗，請核對版本與紀錄完整性')
  })
  assert(isDeepStrictEqual(copy.item,item),'W1 副本題目、背景或共用規則不符')
  assert(isDeepStrictEqual(readCopy(root),copy),'W1 副本已變更，請在保存完成後重試')
  const rows=[],pending=[]
  for(const {n,body} of answers) {
    const saved=copy.answers.find(a=>a.n===n)
    assert(saved?.body===body,`W1 第 ${n} 份副本正文不符`)
    const {score,reason}=saved.meta
    if(score===null || !reason?.trim()) {
      pending.push(n)
      continue
    }
    const {human,humanReason,blind,blindReason}=summary.rows.find(row=>row.n===n)
    rows.push({n,original:{score:human,reason:humanReason},blind:{score:blind,reason:blindReason},
      current:{score,reason},currentMinusOriginal:score-human,currentMinusBlind:score-blind})
  }
  return {total:answers.length,completed:rows.length,pending,rows}
}

const [mode,path,root]=process.argv.slice(2)
assert(path?.trim() && (mode==='rescore' ? process.argv.length===5 && root?.trim() :
  process.argv.length===4 && ['run','verify','disagreements'].includes(mode)),
  'calibrate.mjs run|verify|disagreements benchmarks/score-x/runs/<目錄名> 或 calibrate.mjs rescore <批次目錄> <副本根目錄>')
const out=resolve(path)
if(mode==='run') {
  assert.equal(dirname(out),join(import.meta.dirname,'runs'),'校準紀錄限放在本機 runs/ 下')
  assert(!lstatSync(dirname(out),{throwIfNoEntry:false})?.isSymbolicLink(),'runs/ 不接受符號連結')
}
let result
if(mode==='rescore') result=await rescore(out,resolve(root))
else {
  const {summary}=await calibrate(out,mode==='run')
  result=mode==='disagreements' ? {
    total:summary.rows.length,
    disagreements:summary.rows.filter(r=>r.delta!==0).map(({n,human,blind,delta,humanReason,blindReason})=>({
      n,answer:`benchmarks/score-x-topics/answers/W1/${n}.md`,human,blind,delta,humanReason,blindReason
    }))
  } : summary
}
console.log(JSON.stringify(result,null,2))
