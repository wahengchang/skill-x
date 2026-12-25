import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,cpSync,mkdirSync,rmSync,mkdtempSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {Suite} from './lib/suite.mjs'
import {answerText,confirmedAnswer} from './suite-fixture.mjs'
import {planTicket,planReview} from './management.mjs'
import {item,json,plan,lockProtocol,read,hash} from './packets.mjs'

test('開發題歷史評閱保留逐項判斷，不補數字分數',()=>{
  lockProtocol()
  for(const id of plan.cases){
    const c=item(id), ticket=planTicket(c)
    const design=json('first/dev/'+id+'-generate.json').body
    const audit=json('first/dev/'+id+'-audit.json').body
    const r=planReview(ticket,ticket,'offline',design,audit)
    assert.equal(r.score,null)
    assert.equal(Object.keys(r.decisions).length,ticket.criteria.length)
    assert.throws(()=>planReview(ticket,planTicket({...c,oracle:'changed'}),'offline',design,audit),/version/)
    assert.throws(()=>planReview(ticket,ticket,'offline',design,'{}'))
  }
})

test('live --suite 與 verify 使用同一份題版、原答與評閱，失敗不產生成績',t=>{
  const root=mkdtempSync(join(tmpdir(),'score-x-managed-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const repo=resolve(import.meta.dirname,'../..')
  const suite='score-x-topics', base=join(root,'benchmarks',suite)
  const runner=join(root,'benchmarks/score-x')
  for(const path of ['benchmarks/score-x/lib','scripts/benchmark-x.mjs','skills/score-x/SKILL.md','skills/score-x/references/grading.md',
    ...['management.mjs','evaluate.mjs','packets.mjs','live.mjs','verify.mjs','freeze.sha256','plan/protocol.json','plan/controls.json'].map(f=>'benchmarks/score-x/'+f)]){
    cpSync(join(repo,path),join(root,path),{recursive:true})
  }
  mkdirSync(join(base,'cases'),{recursive:true})
  mkdirSync(join(base,'answers/W1'),{recursive:true})
  const put=(file,value)=>writeFileSync(join(base,file),value)
  put('cases/dev.yaml','- vars: {id: W1, question: "$score-x 3 組網頁開發相關的"}\n- vars: {id: R1, question: "$score-x 20 推理相關的"}\n')
  const body='HIDDEN_REFERENCE\n', metadata={score:1,ai_score:1,reason:'HIDDEN_REASON'}
  put('answers/W1/1.md',answerText(body,{...metadata,status:'draft'}))
  const s=new Suite(root,suite)
  const live=(out,ok=true)=>run(['live.mjs',out,'--suite',suite,'W1'],ok)
  const verify=(out,ok=true)=>run(['verify.mjs',out],ok)
  const run=([script,out,...args],ok)=>{
    const result=spawnSync(process.execPath,[join(runner,script),join(root,out),...args],{
      encoding:'utf8',timeout:15000,env:{CODEX_HOME:root,HOME:root,PATH:root}})
    assert.equal(result.status,ok?0:1,result.stderr)
    return ok ? result.stdout : result.stderr
  }
  assert.match(live('blocked',false),/rubric.md/)
  put('rubric.md','RUBRIC_ONLY_FOR_JUDGE')
  assert.match(live('blocked',false),/有效定稿/)
  assert(!existsSync(join(root,'blocked')))
  put('answers/W1/1.md',confirmedAnswer(suite,s.case('W1'),1,body,metadata))
  writeFileSync(join(root,'auth.json'),'{}')
  // PATH 只有本測試的離線替身。絕不執行真實 CLI。
  writeFileSync(join(root,'codex'),'#!'+process.execPath+'\n'+
    '('+function fixture(){
      const fs=require('node:fs'), path=require('node:path')
      const base=__dirname
      if(process.argv[2]==='--version'){ console.log('offline');return }
      const prompt=fs.readFileSync(0,'utf8')
      const judge=prompt.includes('RUBRIC_ONLY_FOR_JUDGE')
      if(/HIDDEN_REFERENCE|HIDDEN_REASON/.test(prompt)) process.exit(2)
      const mode=fs.readFileSync(path.join(base,'mode'),'utf8')
      if(judge && mode==='drift') fs.appendFileSync(path.join(base,'benchmarks/score-x-topics/rubric.md'),'changed')
      const text=judge?JSON.stringify({score:mode==='invalid'?9:3,reason:'simulated'}):'RAW_ANSWER'
      console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text}}))
      console.log(JSON.stringify({type:'turn.completed'}))
    }.toString()+')()', {mode:0o700})
  const mode=value=>writeFileSync(join(root,'mode'),value)
  const output=(name,task)=>join(root,name,'dev/W1-'+task+'.json')
  mode('valid')
  live('good')
  assert.match(verify('good'),/W1/)
  const prompt = [
    '以下是要遵循的 skill 原文及本次適用的分級參考。僅用提供的材料，不用工具、不尋找其他檔案。只交請求的成品。',
    read('../../skills/score-x/SKILL.md'),read('../../skills/score-x/references/grading.md'),
    '$score-x 3 組網頁開發相關的'
  ].join('\n\n')
  assert.equal(JSON.parse(readFileSync(output('good','generate'))).prompt_sha256,hash(prompt))
  const review=output('good','review'), original=readFileSync(review,'utf8')
  assert.equal(JSON.parse(original).score,3)
  writeFileSync(review,JSON.stringify({...JSON.parse(original),score:4}))
  assert.match(verify('good',false),/評閱與原始紀錄不符/)
  writeFileSync(review,original)
  put('rubric.md','CHANGED_AFTER_RUN')
  assert.match(verify('good',false),/approval_hash 已失效，需複查/)
  put('rubric.md','RUBRIC_ONLY_FOR_JUDGE')
  assert.match(verify('good'),/W1/)
  assert(!existsSync(join(root,'good/dev/R1-generate.json')))
  assert.match(live('good',false),/EEXIST/)
  const raw=output('good','generate')
  writeFileSync(raw,readFileSync(raw,'utf8').replace('RAW_ANSWER','TAMPERED'))
  assert.match(verify('good',false),/AssertionError/)
  for(const name of ['invalid','drift']){
    mode(name)
    assert.match(live(name,false),name==='invalid'?/score/:/複查|變更/)
    assert(existsSync(output(name,'generate')) && existsSync(output(name,'audit')))
    assert(!existsSync(output(name,'review')))
  }
})
