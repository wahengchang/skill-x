import test from 'node:test'
import assert from 'node:assert/strict'
import {blind,blocks,cases,check,criteria,decode,design,grade,json,manifest,prompt,read,samples,sha,source,verify} from './core.mjs'
import {evaluate,timing} from './results.mjs'
import {compare,pack} from './human.mjs'
import {tables} from './tables.mjs'
import {audit,decision} from './audit.mjs'
import {decode as withDiagnostics} from './diagnostics.mjs'

test('frozen inputs, dev allowlist, one source and only mode varies',()=>{
  verify()
  assert.deepEqual(Object.keys(cases),['S01','S02','S03','S04','S05','S06','S07','S08'])
  assert.equal(design.repeats,3)
  const three=['S06','S07','S08'].map((id,i)=>{
    const mode=['light','medium','heavy'][i]
    assert.equal(cases[id],'$say-x '+mode+' '+design.stem)
    return prompt(id).replace('$say-x '+mode+' '+design.stem,'CONTROL')
  })
  assert.equal(new Set(three).size,1)
  assert.equal(manifest().questions[3].depth_basis,'default')
  for(const id of Object.keys(cases)){
    const body='匿名待評'
    assert.deepEqual(blind(id,body),{question:cases[id],answer:body,source,rubric:read('rubric.txt')+'\n'+criteria[id]})
    assert.equal(prompt(id),['以下是指定的 skill 全文。只依據題目所附資料回答，不使用工具，僅輸出給讀者的最終答案。',
      read('../../../skills/say-x/SKILL.md'),'以下是使用者的題目與資料。',cases[id],source].join('\n\n'))
    assert(!prompt(id).includes(criteria[id]))
  }
  for(const bad of ['unknown','__proto__','constructor']){
    assert.throws(()=>blind(bad,''))
    assert.throws(()=>prompt(bad))
  }
})
test('ten legacy expectations and original pilot-01',async()=>{
  const old=json('../examples/calibration.json')
  assert.equal(old.length,10)
  assert.equal(old.filter(r=>r.pass).length,5)
  for(const r of old) assert.equal((await check(r.id,r.text)).screen.pass,r.pass)
  for(const [i,count] of [95,1402,2615,605,61].entries()){
    const id='S0'+(i+1)
    const r=await check(id,read('../reports/pilot-01/'+id+'.md'))
    assert.equal(r.chars,count)
    assert(r.screen.pass)
    assert.deepEqual(r.syntax.map(s=>s.pass),[1,2].includes(i)?[true]:[])
  }
})
test('calibration has three tiers per mode, explicit negative controls, parse independently',async()=>{
  assert.equal(new Set(samples.map(x=>x.id)).size,27)
  assert.equal(json('calibration.json').approval,'pending')
  assert.deepEqual(design.approvals,[])
  for(const id of Object.keys(cases)) for(const tier of ['好','中','差']) {
    assert(samples.some(s=>s.case===id && s.tier===tier && s.reason))
  }
  for (const s of samples) {
    const r=await check(s.case,s.answer)
    assert.equal(r.screen.pass,s.expected.screen,s.id)
    assert.equal(r.syntax.length?r.syntax.every(x=>x.pass):null,s.expected.syntax,s.id)
  }
  assert.equal(blocks(samples[6].answer+'\n'+samples[9].answer).length,2)
  const s=samples[0]
  assert.equal((await check('S01',s.answer.padEnd(101,'字'))).screen.pass,false)
  assert.equal((await check('S06',s.answer.padEnd(101,'字'))).screen.pass,true)
})
const event=text=>({stdout:[{type:'item.completed',item:{type:'agent_message',text}},
  {type:'turn.completed',usage:{input_tokens:80,cached_input_tokens:40}}].map(x=>JSON.stringify(x)).join('\n'),stderr:'',seconds:2})
test('format does not erase scores, uncertainty, judge failure, missing response and unknown usage',async()=>{
  const {answer}=samples[24]
  const v={C:2,U:2,H:2,D:2,depth:'fit',facts:true,task:true,format:false,arrows:'na',
    graph_reason:'na',tail:false,quote:'交給',reason:'缺題目要求的箭頭'}
  const c=await check('S04',answer)
  assert.deepEqual(grade('S04',answer,v,c),{score:8,content:true,media:false,syntax:null,pass:false})
  assert.equal(evaluate('S04',answer,c,event('bad')).status,'error')
  assert.equal(evaluate('S04',answer,c,event(JSON.stringify({...v,quote:'不存在'}))).error,'unmatched_quote')
  assert.equal(evaluate('S04',null,null,null).status,'not_run')
  assert.equal(evaluate('S04',answer,null,null).status,'unrated')
  assert.equal(timing(event('')).error,'empty')
  assert.equal(timing(event('x')).usage.output_tokens,null)
  assert.equal(timing({...event('x'),error:'timeout'}).error,'timeout')
  assert.equal(decode({stdout:'broken'}),null)
  const seq=samples[6]
  const result=grade('S02',seq.answer,{...v,arrows:'pass',quote:'保留庫存',tail:true,format:true},await check('S02',seq.answer))
  assert.equal(result.pass,null)
})
test('human packets with anonymous keys, explicit disagreement and missing labels',()=>{
  const {key,packets}=pack()
  assert.equal(packets.length,27)
  for(const {code,...packet} of packets) {
    const s=samples.find(x=>x.id===key[code])
    assert.deepEqual(packet,blind(s.case,s.answer))
    assert(!code.includes('K'))
  }
  const results={rows:samples.map(s=>({key:s.id,answer_sha256:sha(s.answer),review:{content:true}}))}
  const label={code:packets[0].code,content:false,reason:'synthetic test only'}
  assert.equal(compare(key,[label],results).false_positive,1)
  assert.equal(compare(key,[label],results).missing,26)
  assert.throws(()=>compare(key,[label,label],results))
  assert.throws(()=>compare(key,[{...label,code:'invalid'}],results))
})
test('only a precise pre-turn metadata warning is recoverable, invocation is frozen',()=>{
  const invocation=read('run.mjs').split('const auth=')[1].split('return decode(result)')[0]
  assert(read('recover.mjs').includes('const auth='+invocation))
  const warning='Model metadata for `gpt-6.3-astra` not found. Defaulting to fallback metadata; this can degrade performance and cause issues.'
  const before=[{type:'thread.started'},{type:'item.completed',item:{type:'error',message:warning}},{type:'turn.started'}]
  const record={...event('valid'),stdout:before.map(x=>JSON.stringify(x)).join('\n')+'\n'+event('valid').stdout}
  assert.equal(decode(record),null)
  assert.equal(withDiagnostics(record),'valid')
  assert(timing(record).metadata_fallback)
  assert.equal(withDiagnostics({...record,stdout:record.stdout.replace(warning,'other error')}),null)
  assert.equal(withDiagnostics({...record,stdout:record.stdout.replace('error','command_execution')}),null)
  assert.equal(timing({...record,stdout:record.stdout.replace(warning,'unrelated')}).error,'event_error')
  assert.equal(timing({...record,stdout:record.stdout.replace('thread.started','other')}).error,'event_error')
  assert.equal(timing({...record,stdout:record.stdout.replace('error','command_execution')}).error,'unexpected_tool')
  assert.equal(timing({...event('x'),stdout:'{"type":"turn.failed"}'}).error,'turn_failed')
  assert.equal(timing({...event('x'),stdout:'{"type":"error"}\n'+event('x').stdout}).error,'event_error')
  assert.equal(timing(record,'independent-judge').error,'event_error')
  const other={...record,stdout:record.stdout.replace(design.model,'independent-judge')}
  assert.equal(timing(other,'independent-judge').error,null)
  assert.equal(withDiagnostics(other,'independent-judge'),'valid')
})
test('audit@1 deterministic format and definitive failures precede ambiguity',async()=>{
  const review={status:'assessed',media:true,facts:true,task:true,C:2,U:2,H:2,D:2,arrows:'na',score:8}
  const casesToReject=[
    ['S01','**庫存與付款**'],['S04','庫存不足不請款'],['S05','未說明。未指定。'],
    ['S06','# 庫存與付款'],['S07',samples[6].answer],['S08','**庫存與付款**']
  ]
  for(const [id,text] of casesToReject){
    const checked=await check(id,text)
    assert.equal(decision({id,checked,review}).pass,false)
    assert.equal(review.score,8)
  }
  const checked=await check('S02',samples[6].answer)
  const judge=patch=>decision({id:'S02',checked,review:{...review,arrows:'pass',...patch}}).pass
  assert.equal(judge({tail:true}),null)
  assert.equal(judge({tail:true,facts:false}),false)
  assert.equal(judge({tail:true,syntax:false}),false)
  assert.equal(judge({tail:true,arrows:'fail'}),false)
  assert.equal(judge({arrows:'unknown'}),null)
  assert.equal(judge({arrows:'unknown',facts:false}),false)
  assert.equal(judge({arrows:'unknown',media:false}),false)
})
test('audit@1 independently reconstructs diagnostics and calibration sensitivity',()=>{
  const result=json('../reports/baseline-02.json')
  const original=JSON.stringify(result)
  const a=audit(result)
  assert.deepEqual(a.all,[17,5,2])
  assert.deepEqual(a.withoutFallback,[9,4,2])
  assert.deepEqual([a.calls,a.flagged,a.zeroCache,a.high.length,a.low.length],[75,15,15,8,7])
  assert.deepEqual(a.unflaggedRange,[11206,13725])
  assert.deepEqual(a.lowRange,[6961,7764])
  assert.deepEqual(a.devJudgeHigh,[282743,527454])
  assert.deepEqual(a.calJudgeHigh,[560539,811278])
  assert.deepEqual(a.cleanCalibration,{n:21,mismatches:{content:['K19','K22']}})
  assert.deepEqual(a.calibration.mismatches,{arrows:['K07','K26'],content:['K07','K19','K22','K26'],format:['K26']})
  assert.deepEqual(blocks(samples[6].answer),blocks(samples[7].answer))
  const rows=result.rows.filter(r=>r.key.startsWith('K'))
  assert.deepEqual(rows.slice(6,8).map(r=>r.review.arrows),['fail','pass'])
  for (const id of ['S02','S07','S08'])assert(!rows.some(r=>r.id===id&&r.review.content))
  assert.equal(JSON.stringify(result),original)
})
test('published rows, original calibration expectations and computed tables reconcile',async()=>{
  const results=json('../reports/baseline-02.json')
  assert.equal(results.run,'baseline-02')
  assert.deepEqual(results.approvals,[])
  assert.equal(results.rows.length,51)
  assert.equal(results.frozen,sha(read('freeze.json')))
  for(const row of results.rows){
    const sample=samples.find(s=>s.id===row.key)
    const v=row.review
    if(sample) {
      assert.equal(row.generation,null)
      assert.equal(row.id,sample.case)
      assert.equal(row.answer_sha256,sha(sample.answer))
      assert.deepEqual(row.checked,await check(row.id,sample.answer))
      if(v.status==='assessed')assert(sample.answer.includes(v.quote))
    } else {
      assert.equal(row.id,row.key.slice(0,3))
      assert(row.generation && row.generation.seconds>0)
      assert.match(row.answer_sha256,/^[0-9a-f]{64}$/)
    }
    if(v.status==='assessed') {
      const fields=Object.fromEntries(json('judge.schema.json').required.map(k=>[k,v[k]]))
      const g=grade(row.id,sample?.answer??v.quote,fields,row.checked)
      assert.deepEqual(v,{status:'assessed',...g,...fields})
    } else {
      assert.equal(v.score,null)
      assert.equal(v.pass,null)
    }
  }
  const report=read('../reports/baseline-02.md')
  assert(report.endsWith(tables(results)))
})
