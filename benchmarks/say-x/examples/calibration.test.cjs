const { test } = require('node:test')
const assert = require('node:assert/strict')
const check = require('../checks.cjs')

for (const { id, pass, text } of require('./calibration.json')) {
  test(id + (pass ? ' 正例' : ' 反例'), () => {
    const result = check(text, { vars: { id } })
    assert.equal(result.pass, pass, result.reason)
  })
}
