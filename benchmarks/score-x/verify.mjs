import {managedInputs,managedRun,planTicket,planReview} from './management.mjs'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {plan, all, item, lock, hash, read, controls, controlDesign, sections, packet,
  checkConfig, checkRecord, contrastPackets, json} from './packets.mjs'
import {classify, parse, compare, audit, execute} from './evaluate.mjs'

const root=fileURLToPath(new URL('.',import.meta.url))
const folder=process.argv[2] ? resolve(process.argv[2]) : join(root,'first')
if (existsSync(join(folder,'management.json'))) {
  const {name,caseId}=JSON.parse(readFileSync(join(folder,'management.json'),'utf8'))
  const reviews=await managedRun(folder,managedInputs(name,caseId??undefined))
  console.log(JSON.stringify({verified:reviews.map(r=>r.id)},null,2))
  process.exit(0)
}
lock()
const get=name=>JSON.parse(readFileSync(join(folder,name+'.json'),'utf8'))
const config=get('config')
checkConfig(config)
const skill={entry:read('../../skills/score-x/SKILL.md'),grading:read('../../skills/score-x/references/grading.md')}
const summary={cases:{},controls:{}}
let lastDev=0
const generated=new Map()
const split=c=>plan.validation.includes(c.local_id)?'validation':'dev'

function evidence(c,task,design,label=c.local_id+'-'+task) {
  const record=get(split(c)+'/'+label)
  const first=task==='generate'||label.startsWith('control-')
  checkRecord(record,task==='generate'?plan.generator:plan.judge,packet(task,c,design,skill),
    first ? Date.parse(config.started) : generated.get(c.id))
  if(task==='generate') generated.set(c.id,Date.parse(record.finished))
  if(split(c)==='dev') lastDev=Math.max(lastDev,Date.parse(record.finished))
  else assert(Date.parse(record.started)>=lastDev,'validation must follow development')
  return record.body
}

for(const control of controls) {
  const [id,name,,,criterion]=control
  const design=controlDesign(control)
  const report=audit(evidence(item(id),'audit',design,'control-'+name),design)
  summary.controls[name]={...report,detected:criterion ? report.failed.includes(criterion) : !report.failed.length}
}

for(const id of all) {
  const c=item(id)
  const design=evidence(c,'generate')
  const {rule}=sections(id,design)
  const result=task=>evidence(c,task,design)
  const rawAudit=result('audit')
  const quality=audit(rawAudit,design)
  if(Object.hasOwn(config,'runId') || existsSync(join(folder,split(c),id+'-review.json'))){
    const ticket=planTicket(c)
    assert.deepEqual(get(split(c)+'/'+id+'-review'),planReview(ticket,ticket,config.runId,design,rawAudit))
  }
  const program=id==='P1'?execute(rule):null
  const results=program?.results ?? parse(result('apply'))
  const judgments=classify(c,results)
  const pair=compare(c,parse(result('ab')),parse(result('ba')))
  summary.cases[id]={quality,judgments,pair}
  if(program) summary.program=program
}

console.log(JSON.stringify(summary,null,2))
const flagged=controls.filter(row=>row[4])
const clean=controls.filter(row=>!row[4])
const failures=name=>summary.controls[name].failed
console.log('Control diagnostics',JSON.stringify({
  hits:flagged.filter(([,name,,,key])=>failures(name).includes(key)).length,
  targets:flagged.length,
  extraFlags:Object.fromEntries(flagged.map(([,name,,,key])=>[name,failures(name).filter(k=>k!==key)])),
  cleanFlagged:clean.filter(([,name])=>failures(name).length).map(([,name])=>name)
}))
if(!process.argv[2] || process.argv[3]) {
  const dir=process.argv[3] ? resolve(process.argv[3]) : join(root,'contrast/results')
  const load=name=>JSON.parse(readFileSync(join(dir,name+'.json'),'utf8'))
  const settings=load('config')
  checkConfig(settings)
  const single={}
  const original=parse(json('first/dev/C1-apply.json').body)
  const audits={}
  for(const [label,task,prompt] of contrastPackets()) {
    const row=load(label)
    const config=label==='aligned-E1'&&!process.argv[3]?load('aligned-config'):settings
    checkConfig(config)
    checkRecord(row,plan.judge,prompt,Math.max(Date.parse(config.started),Date.parse(json('first/dev/C1-generate.json').finished)))
    if(task==='audit') {
      const design=label==='aligned-E1'?json('contrast/aligned.json'):json('contrast/plan.json').clean
      audits[label]=audit(row.body,controlDesign(design))
    }
    else {
      const result=parse(row.body)
      assert.deepEqual(Object.keys(result),[label.slice(7)])
      Object.assign(single,result)
    }
  }
  const changed=Object.keys(single).filter(k=>single[k][0]!==original[k][0]||single[k][1]!==original[k][1])
  console.log('Post-hoc only',JSON.stringify({audits,changed,judgments:classify(item('C1'),single)}))
}
if(!process.argv[2]) {
  assert.deepEqual(summary,get('expected'))
  for(const row of (read('first.sha256')+read('contrast.sha256')).trim().split('\n')) {
    const [digest,file]=row.split('  ')
    assert.equal(hash(read(file)),digest,file)
  }
  console.log('First run verified. Semantic judgments replayed from records, P1 re-executed.')
}
