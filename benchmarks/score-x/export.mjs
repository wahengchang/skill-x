// Read-only projection of the five design reviews. Never send this administrative view to a model.
import assert from 'node:assert/strict'
import {json,read,hash,plan,item,all,lock} from './packets.mjs'
import {parse,audit} from './evaluate.mjs'

lock()
const config=json('first/config.json')
const view={schema_version:'1.0-draft',sources:[],cases:[],runs:[],answers:[],rubrics:[],reviews:[]}
const ref=path=>({source_path:'benchmarks/score-x/'+path,revision:hash(read(path))})
for(const id of all) {
  const {skill,local_id,question,source,text,difficulty,target_depth,split,target,oracle,id:key}=item(id)
  const dir='first/'+split+'/'+id
  const path=dir+'-generate.json'
  const design=json(path)
  const review=json(dir+'-audit.json')
  const date=design.started.slice(0,10)
  view.sources.push({id:source,text,revision:hash(text),locator:'/sources/'+view.sources.length,
    reuse:'custom',scope:'本基準原創素材，隨專案提供，未另訂獨立授權',status:'verified',checked_at:date,
    data_license:{status:'pending',pending_reason:'未另訂資料授權'},code_license:{status:'na'}})
  view.cases.push({id:key,skill,local_id,question,source,difficulty,target_depth,split:'dev',group:split})
  const run='first/'+id, answer=run+'/design', rubric='design/'+id+'@1'
  view.runs.push({id:run,kind:'generation',date,...ref('first/config.json'),skill_sha256:plan.skill_sha256,
    model:design.model,versions:{node:config.node,cli:config.version,candidate:plan.candidate},
    config_at_run:{case:key,split:split+'@1',protocol:hash(read('plan/protocol.json')),flags:config.flags,prompt_sha256:design.prompt_sha256}})
  view.answers.push({id:answer,case:key,run,origin:'machine',kind:'text',status:'ok',...ref(path),locator:'/body'})
  view.rubrics.push({id:rubric,case:key,origin:'independent@1',target,oracle,must:plan.must,dimensions:plan.dimensions,
    scale:null,direction:null,decision:plan.decision})
  const rows=parse(review.body)
  const {failed,veto,unlocated}=audit(review.body,design.body)
  const evidence=Object.entries(rows).filter(([k])=>!unlocated.includes(k)).map(([criterion,[,quote]])=>({criterion,quote}))
  assert(evidence.length)
  view.reviews.push({id:run+'/audit',answer,rubric,rater_type:'machine',rater:review.model+'/audit@1',
    date:review.started.slice(0,10),status:'assessed',score:null,must:Object.fromEntries(Object.keys(plan.must).map(k=>[k,rows[k][0]])),
    failed,veto,evidence,unlocated,reason:Object.values(rows).map(r=>r[2]).join(' '),...ref(dir+'-audit.json'),locator:'/body'})
}
for(const rows of Object.values(view).filter(Array.isArray)) assert.equal(rows.length,new Set(rows.map(r=>r.id)).size)
console.log(JSON.stringify(view,null,2))
