import {execFileSync, spawn} from 'node:child_process'
import {existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {plan, controls, item, hash, lock, packet, controlDesign, contrastPackets, flags, checkRecord} from './packets.mjs'

lock()
const root = fileURLToPath(new URL('.',import.meta.url))
const out = resolve(process.argv[2] || join(root,'runs',new Date().toISOString().replaceAll(':','-')))
const contrast = ['--contrast','--aligned'].includes(process.argv[3])
const prior = !contrast && process.argv[3] && resolve(process.argv[3])
const settings = prior && JSON.parse(readFileSync(join(prior,'config.json'),'utf8'))
const auth = join(process.env.CODEX_HOME || join(homedir(),'.codex'),'auth.json')
assert(existsSync(auth),'需先登入 Codex CLI')
const version = execFileSync('codex',['--version'],{encoding:'utf8'}).trim()
const skill = {entry:readFileSync(join(root,'../../skills/score-x/SKILL.md'),'utf8'),
  grading:readFileSync(join(root,'../../skills/score-x/references/grading.md'),'utf8')}
if(settings) {
  assert.equal(settings.version,version)
  assert.equal(settings.node,process.version)
  assert.deepEqual(settings.flags,flags)
}
mkdirSync(resolve(out,'..'),{recursive:true})
mkdirSync(out,{mode:0o700})
console.log(out)
writeFileSync(join(out,'config.json'),JSON.stringify(settings || {version,node:process.version,flags,started:new Date()},null,2)+'\n')

async function call(folder, label, task, prompt) {
  const model = task==='generate' ? plan.generator : plan.judge
  const split=folder===join(out,'dev')?'dev':'validation'
  const old=prior && join(prior,split,label+'.json')
  if(old && existsSync(old)) {
    const raw=readFileSync(old,'utf8')
    const row=JSON.parse(raw)
    checkRecord(row,model,prompt,Date.parse(settings.started))
    writeFileSync(join(folder,label+'.json'),raw,{flag:'wx'})
    console.log(label,'reused')
    return row.body
  }
  if(prior && split==='dev') assert(!existsSync(join(prior,'validation')),'Cannot backfill dev after validation')
  const started = new Date()
  let home, stage='setup', code=null, events=[]
  try {
    home = mkdtempSync(join(folder,'.isolated-'))
    const work = join(home,'work')
    mkdirSync(work)
    const cli = join(home,'.codex')
    mkdirSync(cli)
    symlinkSync(auth,join(cli,'auth.json'))
    const env = {HOME:home,CODEX_HOME:cli,TMPDIR:home,PATH:process.env.PATH,LANG:'en_US.UTF-8'}
    stage='process'
    const proc = spawn('codex',[...flags,'-m',model,'-'],{cwd:work,env,timeout:240000})
    let stdout=''
    proc.stdout.setEncoding('utf8').on('data',data=>stdout+=data)
    proc.stderr.resume()
    proc.stdin.on('error',()=>{})
    proc.stdin.end(prompt)
    code = await new Promise((ok,fail)=>proc.once('error',fail).once('close',ok))
    if(code!==0) throw Error(label+' exit '+code)
    stage='parse'
    events = stdout.trim().split('\n').map(row=>JSON.parse(row))
    stage='events'
    assert(events.at(-1)?.type==='turn.completed' && !events.some(e=>['error','turn.failed'].includes(e.type)),label)
    const items = events.filter(e=>e.item).map(e=>e.item)
    const warning = "Under-development features enabled: skip_host_skill_discovery."
    const observed = items.filter(i=>!(i.type==="error" && i.message?.startsWith(warning)))
    console.log(label,observed.map(i=>i.type))
    assert(observed.every(i=>['reasoning','agent_message'].includes(i.type)),label+' unexpected event or tool use')
    stage='empty'
    const body = items.filter(i=>i.type==='agent_message').at(-1)?.text
    assert(body?.trim(),label)
    const record={model,events:observed.map(i=>i.type),started,finished:new Date(),prompt_sha256:hash(prompt),body}
    stage='save'
    writeFileSync(join(folder,label+'.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx'})
    console.log(label,record.finished)
    return body
  } catch(error) {
    // No raw stderr, prompt, credentials, or model text in failure diagnostics.
    const failure={label,task,model,started,finished:new Date(),prompt_sha256:hash(prompt),
      status:'error',stage,exit:code,events:events.map(e=>e?.item?.type ?? e?.type),pass:null,score:null}
    writeFileSync(join(folder,label+'.error.json'),JSON.stringify(failure,null,2)+'\n',{flag:'wx'})
    throw Error(label+' failed at '+stage+' ('+error.name+')')
  } finally {if(home) rmSync(home,{recursive:true,force:true})}
}

async function batch(tasks) {
  const workers = Array.from({length:3},async()=>{while(tasks.length) await tasks.shift()()})
  const results = await Promise.allSettled(workers)
  for (const result of results) if(result.status==='rejected') throw result.reason
}

if(contrast) {
  const tasks=contrastPackets().filter(([label])=>process.argv[3]==='--contrast'||label==='aligned-E1')
  await batch(tasks.map(([label,task,prompt])=>()=>call(out,label,task,prompt)))
} else for (const [split,ids] of [['dev',plan.cases],['validation',plan.validation]]) {
  const folder=join(out,split)
  mkdirSync(folder)
  const designs = {}
  await batch(ids.map(id=>async()=>{
    designs[id]=await call(folder,id+'-generate','generate',packet('generate',item(id),null,skill))
  }))
  const tasks = ids.flatMap(id=>(id==='P1'?['audit','ab','ba']:['audit','apply','ab','ba']).map(task=>
    ()=>call(folder,id+'-'+task,task,packet(task,item(id),designs[id]))))
  if(split==='dev') for(const control of controls) tasks.push(()=>
    call(folder,'control-'+control[1],'audit',packet('audit',item(control[0]),controlDesign(control))))
  await batch(tasks)
}
