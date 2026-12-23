import {randomUUID} from 'node:crypto'
import {managedInputs,managedRun,planTicket,planReview} from './management.mjs'
import {execFileSync, spawn} from 'node:child_process'
import {existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync, readFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {plan, controls, item, hash, lock, packet, controlDesign, contrastPackets, flags, checkRecord} from './packets.mjs'

// 校準只共用啟動設定和每次獨立的 CLI，不進入正式評測流程。
export function startRun(out,prior) {
  const settings = prior && JSON.parse(readFileSync(join(prior,'config.json'),'utf8'))
  if (prior) {
    assert(!existsSync(join(prior,'management.json')),'管理題組請使用 --suite 和全新輸出目錄')
    assert(!existsSync(join(prior,'calibration.json')),'校準紀錄不可接續正式評測')
  }
  const auth = join(process.env.CODEX_HOME || join(homedir(),'.codex'),'auth.json')
  assert(existsSync(auth),'需先登入 Codex CLI')
  const version = execFileSync('codex',['--version'],{encoding:'utf8'}).trim()
  if(settings) {
    assert.equal(settings.version,version)
    assert.equal(settings.node,process.version)
    assert.deepEqual(settings.flags,flags)
  }
  mkdirSync(resolve(out,'..'),{recursive:true})
  mkdirSync(out,{mode:0o700})
  console.log(out)
  const config={...(settings || {version,node:process.version,flags,started:new Date().toISOString()}),runId:randomUUID()}
  writeFileSync(join(out,'config.json'),JSON.stringify(config,null,2)+'\n',{flag:'wx',mode:0o600})
  return {config,call:invoke.bind(null,{out,prior,settings,auth})}
}

async function invoke({out,prior,settings,auth},folder, label, task, prompt) {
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

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert(!process.argv[2]?.startsWith('--'),'live.mjs <新輸出目錄> [--suite score-x-topics [題號]]')
  const managed=process.argv[3]==='--suite'
  if (managed) assert(process.argv.length===5 || process.argv.length===6,'live.mjs <out> --suite score-x-topics [W1]')
  const inputs=managed ? managedInputs(process.argv[4],process.argv[5]) : null
  if (!managed) lock()
  const root = fileURLToPath(new URL('.',import.meta.url))
  const out = resolve(process.argv[2] || join(root,'runs',new Date().toISOString().replaceAll(':','-')))
  const contrast = ['--contrast','--aligned'].includes(process.argv[3])
  if (!managed && !contrast) assert(!process.argv[3]?.startsWith('--'),'不支援的參數')
  const prior = !managed && !contrast && process.argv[3] && resolve(process.argv[3])
  const skill = {entry:readFileSync(join(root,'../../skills/score-x/SKILL.md'),'utf8'),
    grading:readFileSync(join(root,'../../skills/score-x/references/grading.md'),'utf8')}
  const {config:{runId},call}=startRun(out,prior)

  if(managed) {
    mkdirSync(join(out,'dev'))
    await managedRun(out,inputs,call)
  } else if(contrast) {
    const tasks=contrastPackets().filter(([label])=>process.argv[3]==='--contrast'||label==='aligned-E1')
    await batch(tasks.map(([label,task,prompt])=>()=>call(out,label,task,prompt)))
  } else for (const [split,ids] of [['dev',plan.cases],['validation',plan.validation]]) {
    const folder=join(out,split)
    mkdirSync(folder)
    const tickets=new Map(ids.map(id=>[id,planTicket(item(id))]))
    const designs = {}
    await batch(ids.map(id=>async()=>{
      designs[id]=await call(folder,id+'-generate','generate',packet('generate',item(id),null,skill))
    }))
    const tasks = ids.flatMap(id=>(id==='P1'?['audit','ab','ba']:['audit','apply','ab','ba']).map(task=>
      async()=>{
        const raw=await call(folder,id+'-'+task,task,packet(task,item(id),designs[id]))
        if(task==='audit'){
          lock()
          assert.equal(JSON.parse(readFileSync(join(out,'config.json'),'utf8')).runId,runId,'runId 已變更')
          assert.equal(JSON.parse(readFileSync(join(folder,id+'-audit.json'),'utf8')).body,raw,'評閱原文已變更')
          const saved=JSON.parse(readFileSync(join(folder,id+'-generate.json'),'utf8'))
          assert.equal(saved.body,designs[id],id+' 評閱期間原答有變')
          const review=planReview(tickets.get(id),planTicket(item(id)),runId,designs[id],raw)
          writeFileSync(join(folder,id+'-review.json'),JSON.stringify(review,null,2)+'\n',{flag:'wx',mode:0o600})
        }
      }))
    if(split==='dev') for(const control of controls) tasks.push(()=>
      call(folder,'control-'+control[1],'audit',packet('audit',item(control[0]),controlDesign(control))))
    await batch(tasks)
  }
}
