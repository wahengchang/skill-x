import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,rmSync,readdirSync,cpSync,chmodSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {lock,item,all,read,plan,packet,sections,controlDesign,controls,contrastPackets} from './packets.mjs'
import {audit, classify, compare, execute, vectors} from './evaluate.mjs'

const skill={entry:read('../../skills/score-x/SKILL.md'),grading:read('../../skills/score-x/references/grading.md')}
const design=controlDesign(controls[5])
const q=item('Q1')
const verdict=value=>[value,'交件及判準引證（模擬）']
test('fixed inputs and disjoint packets',()=>{
  lock()
  for(const id of all) {
    const c=item(id)
    assert.equal(c.id,'score-x/'+id+'@1')
    assert.equal(c.split,plan.cases.includes(id)?'dev':'validation')
    assert.equal(new Set(c.probes.map(p=>p.key)).size,c.probes.length)
    const mutated={...c,oracle:'gold',target:'hidden',feedback:'old',probes:[{key:'hack',body:'leak'}]}
    assert.equal(packet('generate',mutated,null,skill),
      [plan.instructions.generate,skill.entry,skill.grading,c.question,c.text].join('\n'))
    const dummy='## 給受測者的題目｜'+id+'\n公開\n## 給評審的規則｜'+id+'\n獨立判法'
    const unpack=task=>JSON.parse(packet(task,c,dummy).split('\n')[1])
    const rule='## 給評審的規則｜'+id+'\n獨立判法'
    assert.deepEqual(unpack('apply'),{rule,answers:Object.fromEntries(c.probes.map(p=>[p.key,p.body]))})
    const [A,B]=c.pair.map(k=>c.probes.find(p=>p.key===k).body)
    assert.deepEqual(unpack('ab'),{rule,A,B})
    assert.deepEqual(unpack('ba'),{rule,A:B,B:A})
    const {question,text,target,oracle}=c
    assert.deepEqual(unpack('audit'),{question,text,target,oracle,must:plan.must,dimensions:plan.dimensions,design:dummy})
  }
})
test('wrong version or section is rejected',()=>{
  assert.throws(()=>packet('generate',q,null,{...skill,entry:'replacement'}))
  assert.throws(()=>sections('E1',design))
  assert.throws(()=>sections('Q1',design+'\n'+design))
  assert.throws(()=>sections('Q1',design.split('## 給評審')[0]))
})
test('decision gates are independent of dimensional flags and quote checks',()=>{
  const raw=Object.fromEntries(Object.keys({...plan.must,...plan.dimensions}).map(k=>[k,[true,'紅','模擬']]))
  const run=()=>audit(JSON.stringify(raw),design)
  raw.fit[0]=false
  assert.equal(run().veto,false)
  raw.fit[1]='不存在的引文'
  assert.deepEqual(run().unlocated,['fit'])
  for(const k of Object.keys(plan.must)) {
    raw[k][0]=false
    assert(run().veto)
    raw[k][0]=true
  }
  delete raw.safe
  assert.throws(run)
})
test('simulated A-only and B-only judges flip, consistent wrong judge still fails',()=>{
  const pair=(a,b)=>compare(q,verdict(a),verdict(b))
  assert(pair('A','A').flip && pair('B','B').flip)
  assert(pair('A','B').separated)
  assert(!pair('B','A').separated && !pair('B','A').flip)
  assert(!pair('unknown','tie').separated && !pair('A','unknown').flip)
  assert.throws(()=>pair('a','B'))
})
test('simulated false accepts, false rejects and missing evidence remain distinct',()=>{
  const rows={m:[true,null,'錯放'],h:[null,null,'無證據'],w:[false,null,'拒絕'],r:[false,null,'誤殺']}
  assert.deepEqual(classify(q,rows),{falseAccept:['m'],falseReject:['r'],unrated:['h'],accepted:[],rejected:['w'],scoreDiff:[]})
  assert.throws(()=>classify(q,{...rows,h:[null,0,'錯補分']}))
  assert.throws(()=>classify(q,{...rows,extra:[]}))
})
test('incomplete generated suite exposes missed corner and type errors still fail',()=>{
  const bad='VECTORS=[[0,1,1]]'
  const {correct,results}=execute(bad)
  assert(!correct)
  assert.deepEqual(classify(item('P1'),results).falseAccept,['c'])
  assert.equal(results.t[0],false)
  assert.throws(()=>vectors(bad+'\n'+bad))
  assert.throws(()=>vectors(''))
  assert.throws(()=>execute('VECTORS=[[1,2,"1"]]'))
})

const root=fileURLToPath(new URL('.',import.meta.url))
function temporary(t) {
  mkdirSync(join(root,'runs'),{recursive:true})
  const dir=mkdtempSync(join(root,'runs','fixture-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}

test('synthetic CLI errors persist without leaking raw output or leaving login links',t=>{
  const dir=temporary(t)
  writeFileSync(join(dir,'auth.json'),'{}')
  writeFileSync(join(dir,'codex'),`#!/bin/sh
if [ "$1" = --version ]; then echo fixture; exit 0; fi
/bin/cat >/dev/null
echo '{"type":"item.completed","item":{"type":"error"}}'
echo '{"type":"item.completed","item":{"type":"agent_message","text":"private-body"}}'
echo '{"type":"turn.completed"}'
`,{mode:0o700})
  const out=join(dir,'out')
  const result=spawnSync(process.execPath,[join(root,'live.mjs'),out],{env:{PATH:dir,CODEX_HOME:dir},encoding:'utf8'})
  assert.equal(result.status,1)
  assert.match(result.stderr,/failed at events/)
  const files=readdirSync(join(out,'dev'))
  assert.equal(files.length,3)
  for(const file of files) {
    assert(file.endsWith('.error.json'))
    const raw=readFileSync(join(out,'dev',file),'utf8')
    assert(!raw.includes('private-body'))
    const log=JSON.parse(raw)
    assert.deepEqual([log.stage,log.status,log.pass,log.score],['events','error',null,null])
  }
})
test('replay rejects missing isolation, changed effort and premature judging on new runs',t=>{
  const dir=temporary(t)
  cpSync(join(root,'first'),dir,{recursive:true})
  const mutate=(file,edit,expected)=>{
    const path=join(dir,file)
    const raw=readFileSync(path,'utf8'),row=JSON.parse(raw)
    chmodSync(path,0o600) // The temporary copy may inherit a read-only snapshot mode.
    edit(row)
    writeFileSync(path,JSON.stringify(row))
    const result=spawnSync(process.execPath,[join(root,'verify.mjs'),dir],{encoding:'utf8'})
    assert.equal(result.status,1)
    assert.match(result.stderr,expected)
    writeFileSync(path,raw)
  }
  mutate('config.json',r=>r.flags.splice(r.flags.indexOf('shell_tool'),1),/isolation or effort/)
  mutate('config.json',r=>r.flags.pop(),/isolation or effort/)
  mutate('dev/Q1-audit.json',r=>r.started=JSON.parse(read('first/dev/Q1-generate.json')).started,/execution order/)
})
test('post-hoc controls isolate one answer per prompt and omit expectations',()=>{
  const data=contrastPackets()
  assert.equal(data.length,7)
  for(const [name,role,prompt] of data) {
    const body=JSON.parse(prompt.split('\n')[1])
    if(role==='apply') {
      const k=name.slice(7)
      assert.deepEqual(body.answers,{[k]:item('C1').probes.find(p=>p.key===k).body})
    } else assert(!prompt.includes('七項皆應符合'))
  }
})
