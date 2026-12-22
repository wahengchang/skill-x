// Offline replay only. Model output is data. Only frozen P1 fixtures execute.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  plan, controls, item, lock, hash, read, packet, sections, controlDesign, checkRecord
} from '../packets.mjs'
import { audit, classify, compare, execute, parse } from '../evaluate.mjs'

lock()
const skill = {
  entry: read('../../skills/score-x/SKILL.md'),
  grading: read('../../skills/score-x/references/grading.md')
}
const file = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const records = JSON.parse(file('records.json'))
const targets = {
  luna: ['gpt-6-luna', 'medium'],
  flash: ['opencode-go/deepseek-v4.1-flash', 'low']
}
const judge = [plan.judge, plan.effort]
const used = new Set()
let devEnd = 0

function check(key, [model, effort], prompt, earliest = 0, validation = false) {
  const row = records[key]
  assert(row && !used.has(key), key)
  used.add(key)
  assert.equal(row.effort, effort, key)
  const startAfter = Math.max(earliest, validation ? devEnd : 0)
  if (model === targets.flash[0]) {
    // OpenCode has a different event vocabulary from Codex.
    assert.equal(row.model, model, key)
    assert.equal(row.prompt_sha256, hash(prompt), key)
    assert(row.body?.trim() && Date.parse(row.started) >= startAfter &&
      Date.parse(row.finished) >= Date.parse(row.started), key)
    assert.deepEqual(row.events, ['step_start', 'text', 'step_finish'])
  } else {
    checkRecord(row, model, prompt, startAfter)
  }
  if (!validation) devEnd = Math.max(devEnd, Date.parse(row.finished))
  return row
}

const result = { controls: {}, luna: {}, flash: {} }
for (const control of controls) {
  const [id, key,,, criterion] = control
  const design = controlDesign(control)
  const row = check('control-' + key, judge, packet('audit', item(id), design))
  const quality = audit(row.body, design)
  result.controls[key] = { ...quality,
    detected: criterion ? quality.failed.includes(criterion) : !quality.failed.length }
}
for (const ids of [plan.cases, plan.validation]) {
  const validation = ids === plan.validation
  for (const id of ids) {
    const c = item(id)
    for (const [name, target] of Object.entries(targets)) {
      const prefix = name + '-' + id + '-'
      const generation = check(prefix + 'generate', target,
        packet('generate', c, null, skill), 0, validation)
      const design = generation.body
      const get = task => check(prefix + task, judge, packet(task, c, design),
        Date.parse(generation.finished), validation).body
      const quality = audit(get('audit'), design)
      const { rule } = sections(id, design)
      const program = id === 'P1' ? execute(rule) : null
      const judgments = classify(c, program?.results ?? parse(get('apply')))
      const pair = compare(c, parse(get('ab')), parse(get('ba')))
      result[name][id] = { quality, judgments, pair }
      if (program) result[name][id].program = program
    }
  }
}
assert.equal(used.size, Object.keys(records).length)
assert.equal(used.size, 54)

function summarize(cases) {
  const rows = plan.cases.map(id => cases[id])
  const count = key => rows.reduce((n, row) => n + row.judgments[key].length, 0)
  return {
    notVetoed: rows.filter(row => !row.quality.veto).length,
    allDimensions: rows.filter(row => !row.quality.failed.length).length,
    correct: count('accepted') + count('rejected'),
    falseAccept: count('falseAccept'),
    falseReject: count('falseReject'),
    unrated: count('unrated'),
    separated: rows.filter(row => row.pair.separated).length,
    flips: rows.filter(row => row.pair.flip).length
  }
}
const baseline = read('first/expected.json')
assert(read('first.sha256').split('\n').includes(hash(baseline) + '  first/expected.json'))
const dev = {
  sol: summarize(JSON.parse(baseline).cases),
  luna: summarize(result.luna),
  flash: summarize(result.flash)
}
console.log(JSON.stringify({
  records_sha256: hash(file('records.json')), count: used.size, dev, ...result
}, null, 2))
