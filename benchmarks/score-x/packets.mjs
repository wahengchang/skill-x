import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

export const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')
export const json = file => JSON.parse(read(file))
export const hash = text => createHash('sha256').update(text).digest('hex')
export const plan = json('plan/protocol.json')
export const controls = json('plan/controls.json')
export const all = [...plan.cases, ...plan.validation]
export const flags = ['exec','--json','--ephemeral','--ignore-user-config','--ignore-rules','--skip-git-repo-check',
  '--sandbox','read-only','--disable','shell_tool','--disable','apps','--disable','multi_agent',
  '--enable','skip_host_skill_discovery','-c','project_doc_max_bytes=0','-c','web_search="disabled"',
  '-c','model_reasoning_effort="'+plan.effort+'"']

export function checkConfig(config) {
  assert(config.version && config.node && Number.isFinite(Date.parse(config.started)))
  assert.deepEqual(config.flags,flags,'isolation or effort settings changed')
}

export function checkRecord(row,model,prompt,earliest) {
  assert.equal(row.model,model)
  assert.equal(row.prompt_sha256,hash(prompt))
  assert(row.body?.trim() && row.events.every(e=>['reasoning','agent_message'].includes(e)) && row.events.includes('agent_message'))
  assert(Date.parse(row.started)>=earliest && Date.parse(row.finished)>=Date.parse(row.started),'execution order')
}

export function contrastPackets() {
  assert.equal(hash(read('contrast/plan.json')),'d7b47c0b27925e306de4ef944a1ddbecb7a957a9b8e1b1cb104b977f28fc197f')
  assert.equal(hash(read('contrast/aligned.json')),'8de643a15e9901bc6c87d4a1fe2f38cc52aace55c5998d27ce72ec6ecfad3099')
  const {clean}=json('contrast/plan.json')
  const c=item('C1')
  const {body}=json('first/dev/C1-generate.json')
  return [
    ...c.probes.map(probe=>['single-'+probe.key,'apply',packet('apply',{...c,probes:[probe]},body)]),
    ['clean-E1','audit',packet('audit',item('E1'),controlDesign(clean))],
    ['aligned-E1','audit',packet('audit',item('E1'),controlDesign(json('contrast/aligned.json')))]
  ]
}
export const item = id => json('plan/' + (plan.validation.includes(id) ? 'validation/' : 'dev/') + id + '.json')

export function lockProtocol() {
  const list = read('freeze.sha256')
  assert.equal(hash(list), '1a210b35f77cc4cee4f12b0488bde568ae247bfcd4c0c51a342e5c205cd17d0d')
  const protocol=read('plan/protocol.json')
  assert(list.split('\n').includes(hash(protocol)+'  plan/protocol.json'),'protocol version')
  assert.deepEqual(JSON.parse(protocol),plan)
  return list
}
export function lock() {
  const list=lockProtocol()
  for (const row of list.trim().split('\n')) {
    const [digest,file] = row.split('  ')
    assert.equal(hash(read(file)), digest, file)
  }
}
export function sections(id, design) {
  const q = '## 給受測者的題目｜' + id
  const r = '## 給評審的規則｜' + id
  const parts = design.trim().split('\n' + r + '\n')
  assert.equal(parts.length, 2, id + ' 評審段')
  assert(parts[0].startsWith(q+'\n') && parts[1].trim() && parts[0].slice(q.length).trim())
  assert.equal((design.match(/^## 給(?:受測者的題目|評審的規則)｜/gm)||[]).length, 2)
  return {question:parts[0],rule:r+'\n'+parts[1]}
}
export const controlDesign = ([id,,q,r]) =>
  '## 給受測者的題目｜'+id+'\n\n'+q+'\n\n## 給評審的規則｜'+id+'\n\n'+r

// Never spread a case, review, or probe into a model request.
export function packet(task, c, design, skill) {
  const {question,text,target,oracle,pair,probes,local_id:id} = c
  const {instructions,must,dimensions} = plan
  const pack = (instruction,data) => instruction + '\n' + JSON.stringify(data)
  if (task === 'generate') {
    const {entry,grading} = skill
    assert.equal(hash(entry),plan.skill_sha256)
    assert.equal(hash(grading),plan.grading_sha256)
    return instructions.generate+'\n'+entry+'\n'+grading+'\n'+question+'\n'+text
  }
  if (task === 'audit') return pack(instructions.audit,{question,text,target,oracle,must,dimensions,design})
  const {rule} = sections(id,design)
  if (task === 'apply') return pack(instructions.apply,{rule,answers:Object.fromEntries(probes.map(p=>[p.key,p.body]))})
  assert(['ab','ba'].includes(task))
  const [A,B] = (task === 'ab' ? pair : pair.toReversed()).map(k=>probes.find(p=>p.key===k).body)
  return pack(instructions.pair,{rule,A,B})
}
