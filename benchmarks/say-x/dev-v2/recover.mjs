import assert from 'node:assert/strict'
import {execFile,execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {homedir,tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'
import {blind,cases,design,json,prompt,read,root,sha,verify} from './core.mjs'

const save=(file,value)=>writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600})
import {decode,diagnostics} from './diagnostics.mjs'
import {existsSync} from 'node:fs'

// The frozen invocation is repeated verbatim, verified by the offline tests.
// Only supply a missing judge packet when the original text is intact.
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
  return decode(result,judge?design.judge:design.model)
}

verify()
const run=process.argv[2]
assert(/^[a-z0-9][a-z0-9-]{0,60}$/.test(run??''))
assert.equal(process.version,design.node)
assert.equal(execFileSync('codex',['--version'],{encoding:'utf8'}).trim(),design.cli)
const out=resolve(root,'../runs',run)
for (const marker of ['start','end']) {
  const data=json(join(out,marker+'.json'))
  assert.equal(data.run,run)
  assert.equal(data.frozen,sha(read('freeze.json')))
}
for(const id of Object.keys(cases)) for(let i=1;i<=design.repeats;i++) {
  const key=id+'-'+i
  const path=join(out,key+'.judge.json')
  const extra=join(out,key+'.supplement.json')
  if(existsSync(path)||existsSync(extra)) continue
  const record=json(join(out,key+'.answer.json'))
  if(!diagnostics(record).metadata||!decode(record)) continue
  assert.equal(record.input_sha256,sha(prompt(id)))
  const packet=blind(id,decode(record))
  const started=new Date()
  const result=await call(extra,JSON.stringify(packet),true)
  save(join(out,key+'.supplement-time.json'),{started,ended:new Date(),revision:sha(read(extra))})
  console.log(key,result?'supplemental review':'judge error')
}
verify()
