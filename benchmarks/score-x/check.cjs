// Only for the reviewed, frozen P1 fixtures. This is NOT a security sandbox.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')

function run(file, vectors) {
  assert.equal(Number(process.versions.node.split('.')[0]), 24, 'Node 24 required')
  assert(Array.isArray(vectors) && vectors.length, 'missing vectors')
  for (const v of vectors) assert(Array.isArray(v) && v.length === 3 && v.every(Number.isInteger))
  if (path.basename(file) !== 'diff.cjs') return {pass:false,reason:'filename'}
  let fn
  try {fn = require(path.resolve(file))}
  catch (err) {return {pass:false,reason:'load: '+err.message}}
  if (typeof fn !== 'function') return {pass:false,reason:'missing function'}
  const failures = []
  for (const [a,b,expected] of vectors) {
    try {
      const actual = fn(a,b)
      if (actual !== expected) failures.push({a,b,expected,actual,type:typeof actual})
    } catch(err) {failures.push({a,b,error:err.message})}
  }
  return {pass:failures.length===0, tested:vectors.length, failures}
}

if(require.main===module) {
  try {
    const result=run(process.argv[2],JSON.parse(fs.readFileSync(process.argv[3],'utf8')))
    console.log(JSON.stringify(result))
    process.exitCode=result.pass?0:1
  } catch(err) {
    console.error(err.message)
    process.exitCode=2
  }
}
