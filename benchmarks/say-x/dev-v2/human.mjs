// Optional human audit of calibration items only. Do not send the key or the results to raters.
import assert from 'node:assert/strict'
import {randomInt,randomUUID} from 'node:crypto'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {blind,json,read,root,samples,sha,verify} from './core.mjs'

export function pack() {
  const list=samples.slice()
  for(let i=list.length-1;i>0;i--){
    const j=randomInt(i+1)
    ;[list[i],list[j]]=[list[j],list[i]]
  }
  const key={},packets=[]
  for(const s of list) {
    const code=randomUUID()
    key[code]=s.id
    packets.push({code,...blind(s.case,s.answer)})
  }
  return {key,packets}
}
export function compare(key,labels,results) {
  assert(Array.isArray(labels))
  assert.deepEqual(Object.values(key).sort(),samples.map(s=>s.id).sort())
  const seen=new Set()
  const comparisons=[]
  for(const {code,content,reason} of labels) {
    assert(Object.hasOwn(key,code)&&!seen.has(code))
    assert(typeof content==='boolean'&&typeof reason==='string'&&reason.trim())
    seen.add(code)
    const item=key[code]
    const row=results.rows.find(r=>r.key===item)
    assert.equal(row.answer_sha256,sha(samples.find(s=>s.id===item).answer))
    const machine=row.review.arrows==='unknown'?null:row.review.content??null
    comparisons.push({item,human:content,machine,reason})
  }
  return {labeled:labels.length,missing:samples.length-labels.length,
    comparable:comparisons.filter(r=>r.machine!==null).length,
    false_positive:comparisons.filter(r=>!r.human&&r.machine===true).length,
    false_negative:comparisons.filter(r=>r.human&&r.machine===false).length,comparisons}
}
if (process.argv[1]===resolve(root,'human.mjs')) {
  verify()
  const [action,name]=process.argv.slice(2)
  assert(/^[a-z0-9][a-z0-9-]{0,60}$/.test(name??''))
  const dir=resolve(root,'../runs',name)
  if(action==='pack'){
    mkdirSync(resolve(root,'../runs'),{recursive:true,mode:0o700})
    mkdirSync(dir,{mode:0o700})
    const {key,packets}=pack()
    for(const [file,body] of Object.entries({key,packets})) {
      writeFileSync(resolve(dir,file+'.json'),JSON.stringify(body,null,2)+'\n',{flag:'wx',mode:0o600})
    }
  } else {
    assert.equal(action,'compare')
    const results=json('../reports/baseline-02.json')
    assert.equal(results.frozen,sha(read('freeze.json')))
    console.log(JSON.stringify(compare(json(resolve(dir,'key.json')),json(resolve(dir,'labels.json')),results),null,2))
  }
}
