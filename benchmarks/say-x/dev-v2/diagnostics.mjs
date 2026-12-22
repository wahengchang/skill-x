// Preserve the frozen parser. Recognize exactly one non-tool Codex diagnostic.
import {decode as frozenDecode,design} from './core.mjs'

export function diagnostics(record,model=design.model) {
  const events=[]
  for(const line of record.stdout.trim().split('\n')) {
    try {events.push(JSON.parse(line))} catch {return {record,metadata:false}}
  }
  const warning='Model metadata for `'+model+'` not found. Defaulting to fallback metadata; this can degrade performance and cause issues.'
  const metadata=events[0]?.type==='thread.started' && events[1]?.type==='item.completed' && events[1].item?.type==='error' &&
    events[1].item.message===warning && events[2]?.type==='turn.started'
  if (!metadata) return {record,metadata:false}
  return {record:{...record,stdout:events.filter((_,i)=>i!==1).map(x=>JSON.stringify(x)).join('\n')},metadata:true}
}
export function decode(record,model=design.model) {
  const clean=diagnostics(record,model).record
  if (clean.stdout.trim().split('\n').some(line=>{
    try { return ['error','turn.failed'].includes(JSON.parse(line).type) } catch { return true }
  })) return null
  return frozenDecode(clean)
}
