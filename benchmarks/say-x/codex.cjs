// Promptfoo local provider. Only the skill, question and source enter the prompt.
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const skill = readFileSync(join(__dirname, '../../skills/say-x/SKILL.md'), 'utf8')
const skillSha256 = createHash('sha256').update(skill).digest('hex')

module.exports = class Codex {
  id() { return 'codex-say-x' }

  async callApi(prompt) {
    const cwd = mkdtempSync(join(tmpdir(), 'say-x-'))
    try {
      const answer = join(cwd, 'answer.md')
      const args = ['exec', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check',
        '--sandbox', 'read-only', '--color', 'never', '-o', answer]
      if (process.env.SAY_X_MODEL) args.push('--model', process.env.SAY_X_MODEL)
      const run = spawnSync('codex', [...args, '-'], {
        cwd, encoding: 'utf8', timeout: 120000,
        input: ['以下是本次指定的 skill 全文。只依據題目所附資料回答，不使用工具，僅輸出給讀者的最終答案。',
          skill, '以下是使用者的題目與資料。', prompt].join('\n\n'),
      })
      if (run.error || run.status !== 0) {
        return { error: run.error?.message || 'codex exec failed (exit ' + run.status + '). Check codex login status and model availability.' }
      }
      const output = readFileSync(answer, 'utf8').trim()
      if (!output) return { error: 'Empty Codex response' }
      const model = run.stderr.match(/^model:\s*(.+)$/m)?.[1] || process.env.SAY_X_MODEL || 'default'
      return { output, metadata: { model, skillSha256 } }
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  }
}
