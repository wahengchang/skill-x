import assert from 'node:assert/strict'
import {execFile,execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {homedir,tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'
import {blind,cases,decode,design,manifest,prompt,read,root,samples,sha,verify} from './core.mjs'

const save=(file,value)=>writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600})
const [mode,run]=process.argv.slice(2)
if (mode==='freeze') {
  save(join(root,'freeze.json'),manifest())
  console.log('Frozen',sha(read('freeze.json')))
  process.exit(0)
}
verify()
assert(mode==='run' && /^[a-z0-9][a-z0-9-]{0,60}$/.test(run??''),'run <fresh-lowercase-name>')
assert.equal(process.version,design.node)
assert.equal(execFileSync('codex',['--version'],{encoding:'utf8'}).trim(),design.cli)
const out=resolve(root,'../runs',run)
mkdirSync(resolve(root,'../runs'),{recursive:true,mode:0o700})
mkdirSync(out,{mode:0o700})
const frozen=sha(read('freeze.json'))
save(join(out,'start.json'),{run,frozen,started:new Date(),design})
const auth=resolve(process.env.CODEX_HOME??join(homedir(),'.codex'),'auth.json')
async function call(path,input,judge) {
  const temp=mkdtempSync(join(tmpdir(),'say-dev-'))
  const home=join(temp,'home'),cwd=join(temp,'empty'),config=join(home,'.codex')
  const start=performance.now()
  let result
  try {
    mkdirSync(cwd)
    mkdirSync(config,{recursive:true})
    symlinkSync(auth,join(config,'auth.json'))
    const args=['exec','--json','--ephemeral','--ignore-user-config','--skip-git-repo-check',
      '--disable','shell_tool','--disable','multi_agent','--sandbox','read-only',
      '-c','web_search="disabled"','-c','model_reasoning_effort="'+design.effort+'"',
      '--model',judge?design.judge:design.model]
    if (judge) {
      writeFileSync(join(temp,'schema.json'),read('judge.schema.json'))
      args.push('--output-schema',join(temp,'schema.json'))
    }
    const job=promisify(execFile)('codex',[...args,'-'],{cwd,timeout:design.timeout_ms,
      maxBuffer:4*1024*1024,env:{PATH:process.env.PATH,HOME:home,CODEX_HOME:config,TMPDIR:temp}})
    job.child.stdin.on('error',()=>{})
    job.child.stdin.end(input)
    result=await job.catch(e=>({stdout:e.stdout??'',stderr:e.stderr??'',error:e.killed?'timeout':'cli_error'}))
  } finally {rmSync(temp,{recursive:true,force:true})}
  const seconds=+( (performance.now()-start)/1000 ).toFixed(3)
  save(path,{seconds,input_sha256:sha(input),...result})
  return decode(result)
}
async function pool(queue,work) {
  await Promise.all(Array.from({length:design.concurrency},async()=>{
    while(queue.length) await work(queue.shift())
  }))
}
const jobs=[]
for(let i=1;i<=design.repeats;i++) for(const id of Object.keys(cases)) jobs.push({key:id+'-'+i,id})
const reviews=[]
await pool(jobs,async({id,key})=>{
  const answer=await call(join(out,key+'.answer.json'),prompt(id),false)
  console.log(key,answer?'response':'no usable response')
  if (answer) reviews.push({key,id,answer})
})
// Only the controller sees the file key and expected values. One empty session per packet.
for (const {id:key,case:id,answer} of samples) reviews.push({key,id,answer})
verify()
await pool(reviews,async({id,key,answer})=>{
  const packet=blind(id,answer)
  const review=await call(join(out,key+'.judge.json'),JSON.stringify(packet),true)
  console.log(key,review?'review':'judge error')
})
verify()
save(join(out,'end.json'),{run,frozen,ended:new Date()})
