import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {blind,cases,check,design,grade,json,prompt,read,root,samples,sha,verify} from './core.mjs'
import {decode,diagnostics} from './diagnostics.mjs'

const fields=['input_tokens','cached_input_tokens','cache_write_input_tokens','output_tokens','reasoning_output_tokens']
export function timing(record,model=design.model) {
  if (!record) return null
  const {stdout,seconds,stderr}=record
  let events=[]
  try {events=stdout.trim().split('\n').map(line=>JSON.parse(line))} catch {}
  const last=events.at(-1)
  const usage=Object.fromEntries(fields.map(field=>[field,last?.usage?.[field]??null]))
  const {metadata}=diagnostics(record,model)
  const tool=events.some((e,i)=>!(i===1&&metadata)&&e.item&&!['agent_message','reasoning','error'].includes(e.item.type))
  const rejected=events.some((e,i)=>!(i===1&&metadata)&&(e.item?.type==='error'||e.type==='error'))
  const failed=events.some(e=>e.type==='turn.failed')
  const error=record.error??(failed?'turn_failed':rejected?'event_error':tool?'unexpected_tool':
    last?.type!=='turn.completed'?'incomplete':!decode(record,model)?'empty':null)
  return {seconds,usage,cost:null,error,metadata_fallback:metadata,
    model_list_timeouts:(stderr.match(/failed to refresh available models: request timed out/g)??[]).length,
    diagnostics:events.filter(e=>e.type==='error'||e.item?.type==='error').length+
    (stderr.match(/\b(?:ERROR|WARN)\b/g)??[]).length}
}
export function evaluate(id,text,checked,record) {
  if (!text) return {status:'not_run',score:null,pass:null}
  if (!checked) return {status:'unrated',score:null,pass:null,error:'verifier_error'}
  const raw=record&&decode(record,design.judge)
  if (!raw) return {status:'error',error:timing(record,design.judge)?.error??'missing_review',score:null,pass:null}
  let v
  try {v=JSON.parse(raw)} catch {return {status:'error',error:'invalid_json',score:null,pass:null}}
  try {
    const gradeResult=grade(id,text,v,checked)
    return {status:'assessed',...gradeResult,...v}
  } catch {
    return {status:'error',error:text.includes(v?.quote)?'invalid_fields':'unmatched_quote',score:null,pass:null}
  }
}
export async function compile(run) {
  verify()
  assert(/^[a-z0-9][a-z0-9-]{0,60}$/.test(run))
  const dir=resolve(root,'../runs',run)
  const start=json(resolve(dir,'start.json')),end=json(resolve(dir,'end.json'))
  const frozen=sha(read('freeze.json'))
  assert.equal(start.frozen,frozen)
  assert.equal(end.frozen,frozen)
  assert.deepEqual(start.design,design)
  assert.equal(start.run,run)
  assert.equal(end.run,run)
  const rows=[]
  const threads=new Set()
  function take(file,input,model=design.model) {
    if (!existsSync(file)) return null
    const data=json(file)
    assert.equal(data.input_sha256,sha(input))
    if (decode(data,model)) {
      const thread=JSON.parse(data.stdout.split('\n')[0]).thread_id
      assert(thread && !threads.has(thread),'missing or duplicate session')
      threads.add(thread)
    }
    return data
  }
  async function add(key,id,sample) {
    const path=resolve(dir,key)
    const gen=sample?null:take(path+'.answer.json',prompt(id))
    const answer=sample?.answer??(gen&&decode(gen))
    const supplemental=existsSync(path+'.supplement.json')
    if (supplemental) assert(!sample&&!existsSync(path+'.judge.json')&&diagnostics(gen).metadata&&answer)
    const judge=answer?take(path+(supplemental?'.supplement.json':'.judge.json'),JSON.stringify(blind(id,answer)),design.judge):null
    const checked=answer?await check(id,answer).catch(()=>null):null
    const review=evaluate(id,answer,checked,judge)
    const row={key,id,answer_sha256:answer?sha(answer):null,answer_error:sample?null:gen?timing(gen).error:'missing_answer',
      generation:timing(gen),judge:timing(judge,design.judge),supplemental,checked,review}
    rows.push(row)
  }
  for(const id of Object.keys(cases)) for(let i=1;i<=design.repeats;i++) await add(id+'-'+i,id)
  for(const sample of samples) await add(sample.id,sample.case,sample)
  const result={run,frozen,started:start.started,ended:end.ended,independent_sessions:threads.size,
    rater_type:'machine',rater:design.judge,approvals:[],rows}
  assert(!/\/Users\/|\/home\/|\/private\/|\/tmp\/|https?:\/\/|sk-[A-Za-z0-9_-]{12}|[\w.-]+@[\w.-]+\.\w+|[a-f0-9]{8}-[a-f0-9]{4}-/i.test(JSON.stringify(result)),'inspect for private identifiers')
  return result
}
if (process.argv[1]===resolve(root,'results.mjs')) {
  const run=process.argv[2]
  assert(run)
  console.log(JSON.stringify(await compile(run),null,2))
}
