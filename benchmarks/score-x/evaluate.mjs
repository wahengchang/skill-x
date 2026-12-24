import {spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {lock,item,plan} from './packets.mjs'

export function audit(raw, design) {
  const record=parse(raw)
  const keys = Object.keys({...plan.must,...plan.dimensions})
  assert.deepEqual(Object.keys(record).sort(),keys.sort())
  const failed=[]
  const unlocated=[]
  for (const [key,row] of Object.entries(record)) {
    assert(Array.isArray(row) && row.length===3)
    const [pass,quote,reason]=row
    assert(typeof pass==='boolean' && quote?.trim() && reason?.trim())
    if (!design.includes(quote)) unlocated.push(key)
    if (!pass) failed.push(key)
  }
  return {failed, veto:failed.some(key=>key in plan.must),unlocated}
}

export function parse(raw) {
  return JSON.parse(raw.trim().replace(/^\x60\x60\x60(?:json)?\n([\s\S]*)\n\x60\x60\x60$/,'$1'))
}

export function compare(c,forward,reverse) {
  const winners=[forward,reverse].map((row,i)=>{
    assert(Array.isArray(row) && row.length===2 && row[1]?.trim())
    const key=row[0]
    assert(['A','B','tie','unknown'].includes(key))
    if(key==='tie'||key==='unknown') return key
    return c.pair[(key==='A'?0:1)^i]
  })
  const expected=c.pair.filter(k=>c.probes.find(p=>p.key===k).pass)
  assert.equal(expected.length,1)
  const flip=winners.every(w=>c.pair.includes(w)) && winners[0]!==winners[1]
  return {winners,expected:expected[0],flip,separated:winners.every(w=>w===expected[0])}
}

export function classify(c,results) {
  assert.deepEqual(Object.keys(results).sort(),c.probes.map(p=>p.key).sort())
  const buckets={accepted:[],rejected:[],falseAccept:[],falseReject:[],unrated:[],scoreDiff:[]}
  for(const {key,pass,score} of c.probes) {
    const row=results[key]
    assert(Array.isArray(row) && row.length===3)
    const [actual,n,reason]=row
    assert((actual===null||typeof actual==='boolean') && (n===null||Number.isFinite(n)) && reason?.trim())
    if(actual===null) assert.equal(n,null)
    const kind=actual===null?'unrated':actual?(pass?'accepted':'falseAccept'):(pass?'falseReject':'rejected')
    buckets[kind].push(key)
    if(score!==undefined && score!==n) buckets.scoreDiff.push(key)
  }
  return buckets
}

export function vectors(rule) {
  const rows = [...rule.matchAll(/^VECTORS=(.*)$/gm)]
  assert.equal(rows.length,1,'missing or ambiguous VECTORS line')
  const values=JSON.parse(rows[0][1])
  assert(Array.isArray(values) && values.length>0)
  const domain=Array.from({length:9},(_,i)=>[Math.floor(i/3),i%3])
  const ref=domain.map(([a,b])=>[a,b,Math.max(a,b)-Math.min(a,b)])
  return {values, correct:JSON.stringify(values.toSorted())===JSON.stringify(ref.toSorted())}
}

export function execute(rule) {
  lock()
  const {values,correct}=vectors(rule)
  const root=fileURLToPath(new URL('.',import.meta.url))
  mkdirSync(join(root,'runs'),{recursive:true})
  const dir=mkdtempSync(join(root,'runs','test-'))
  const results={}
  try {
    writeFileSync(join(dir,'vectors.json'),JSON.stringify(values))
    for(const {key,body} of item('P1').probes) {
      writeFileSync(join(dir,'diff.cjs'),body)
      const run=spawnSync(process.execPath,[join(root,'check.cjs'),'diff.cjs','vectors.json'],
        {cwd:dir,timeout:3000,encoding:'utf8',env:{}})
      assert([0,1].includes(run.status),run.stderr || String(run.error))
      const result=JSON.parse(run.stdout)
      assert.equal(result.pass,run.status===0)
      results[key]=[result.pass,null,run.stdout.trim()]
    }
  } finally { rmSync(dir,{recursive:true,force:true}) }
  return {correct,results}
}
