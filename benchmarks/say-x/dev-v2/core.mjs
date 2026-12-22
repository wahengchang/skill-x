import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {parse} from 'yaml'
import screen from './screen.cjs'

export const root = import.meta.dirname
export const read = file => readFileSync(resolve(root,file),'utf8')
export const json = file => JSON.parse(read(file))
export const sha = data => createHash('sha256').update(data).digest('hex')
export const design = json('design.json')
export const criteria = json('criteria.json')
export const samples = json('calibration.json').rows
const old = parse(read('../cases/dev.yaml')).map(row => row.vars)
const skill = read('../../../skills/say-x/SKILL.md')
export const source = old[0].source
assert.deepEqual(old.map(x=>x.id),['S01','S02','S03','S04','S05'])
assert(old.every(x => x.source===source))
export const cases = Object.fromEntries(old.map(x=>[x.id,x.question]))
for (const [id,mode] of Object.entries(design.controls)) cases[id]='$say-x '+mode+' '+design.stem
assert.deepEqual(Object.keys(cases),Object.keys(criteria))
const rubric=read('rubric.txt')
export function prompt(id) {
  assert(Object.hasOwn(cases,id))
  return ['以下是指定的 skill 全文。只依據題目所附資料回答，不使用工具，僅輸出給讀者的最終答案。',skill,'以下是使用者的題目與資料。',cases[id],source].join('\n\n')
}
export function blind(id,answer) {
  assert(Object.hasOwn(cases,id))
  return {question:cases[id],source,answer,rubric:rubric+'\n'+criteria[id]}
}
export const chars = text => [...text.replace(/\s/gu,'')].length
export const blocks = text => [...text.matchAll(/^ {0,3}(\x60{3,}|~{3,})[ \t]*mermaid[ \t]*\r?\n([\s\S]*?)^ {0,3}\1[ \t]*\r?$/gmi)].map(m=>m[2])
let mermaid
export async function check(id,answer) {
  const result = screen(answer,{vars:{id}})
  const code=blocks(answer)
  const syntax=[]
  for (const diagram of code) {
    if (!mermaid) {
      const {JSDOM}=await import('jsdom')
      globalThis.window=new JSDOM('').window
      globalThis.document=window.document
      mermaid=(await import('mermaid')).default
      mermaid.initialize({startOnLoad:false,securityLevel:'strict'})
    }
    try {
      const parsed=await mermaid.parse(diagram)
      syntax.push({pass:true,type:parsed.diagramType})
    } catch(e) {
      if (e instanceof TypeError || e instanceof ReferenceError) throw e
      syntax.push({pass:false,reason:'Mermaid parse rejected'})
    }
  }
  return {screen:result,syntax,chars:chars(answer)}
}
export function grade(id,answer,review,checked) {
  const schema=json('judge.schema.json')
  assert.deepEqual(Object.keys(review).sort(),schema.required.sort())
  for (const [key,rule] of Object.entries(schema.properties)) {
    const v=review[key]
    if (rule.enum) assert(rule.enum.includes(v))
    else assert(typeof v===rule.type && (rule.type!=='string'||v.trim()))
  }
  const {C,U,H,D,facts,task,format,arrows,quote,depth,tail}=review
  assert(answer.includes(quote) && [...quote].length>=2 && [...quote].length<=24)
  assert((depth==='fit')===(D===2))
  assert(!tail || id==='S02')
  assert((arrows==='na')===(checked.syntax.length===0))
  const graph=arrows==='pass'||arrows==='na'
  const content=facts && task && C===2 && U>=1 && H===2 && D===2 && graph
  const syntax=checked.syntax.length ? checked.syntax.every(x=>x.pass) : null
  const media=format && (id!=='S01'||checked.chars<=100) &&
    (id!=='S02'||(checked.syntax.length===1 && checked.syntax[0].type==='sequence')) &&
    (id!=='S03'||checked.syntax.some(x=>x.type?.startsWith('state')))
  const pass=arrows==='unknown'||tail ? null : content && media && syntax!==false
  return {score:C+U+H+D,content,media,syntax,pass}
}
const files=['design.json','criteria.json','rubric.txt','judge.schema.json','calibration.json','screen.cjs',
 'core.mjs','run.mjs','package.json','package-lock.json','../cases/dev.yaml','../examples/calibration.json',
 '../../../skills/say-x/SKILL.md']
export function manifest() {
  return {
    version:design.version,
    sha256:Object.fromEntries(files.map(name=>[name,sha(readFileSync(resolve(root,name)))])),
    questions:Object.entries(cases).map(([id,q])=>({id:'say-x/'+id+'@1',split:'dev',source:design.source,
      difficulty:null,target_depth:q.match(/^\$say-x (light|medium|heavy) /)?.[1]??'medium',
      depth_basis:id==='S04'?'default':'explicit',prompt_sha256:sha(prompt(id))})),
    source_sha256:sha(source)
  }
}
export function verify() {assert.deepEqual(manifest(),json('freeze.json'),'Unexpected input or runner revision')}
export function decode({stdout,error}) {
  if (error) return null
  try {
    const events=stdout.trim().split('\n').map(s=>JSON.parse(s))
    if (events.some(e=>e.type==='turn.failed'||(e.item&&!['agent_message','reasoning'].includes(e.item.type)))) return null
    if (events.at(-1)?.type!=='turn.completed') return null
    return events.filter(e=>e.type==='item.completed'&&e.item.type==='agent_message').at(-1)?.item.text.trim()||null
  } catch {return null}
}
