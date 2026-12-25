import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import test from 'node:test'
import {fileURLToPath} from 'node:url'
import {resolveBenchReview} from '../../scripts/benchmark-x.mjs'

const skill = 'dev/skills/bench-review'
const repo = fileURLToPath(new URL('../..', import.meta.url))

test('選用固定本機 checkout 並拒絕錯版、缺入口和本機異動', t => {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'benchmark x '))
  t.after(() => rmSync(root, {recursive: true, force: true}))
  const env = {PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1'}
  const git = (...args) => {
    const result = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', '-C', root, ...args], {env, encoding: 'utf8'})
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trim()
  }
  git('init', '--quiet', '--template=')
  for (const entry of ['scripts/install-bench-review.sh', ...['open.sh', 'suite.mjs', 'review.mjs'].map(name => `${skill}/scripts/${name}`)]) {
    const file = join(root, entry)
    mkdirSync(dirname(file), {recursive: true})
    writeFileSync(file, '# synthetic entry\n')
  }
  git('add', '.')
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--quiet', '-m', 'Synthetic checkout')
  const head = git('rev-parse', 'HEAD')

  assert.equal(resolveBenchReview(undefined), join(repo, 'benchmarks/score-x/lib'))
  assert.equal(resolveBenchReview(root, head), join(root, skill))
  assert.throws(() => resolveBenchReview('', head), /絕對路徑/)
  assert.throws(() => resolveBenchReview(join(root, skill), head), /根目錄/)
  assert.throws(() => resolveBenchReview(root), /固定版本/)

  const missing = spawnSync('sh', ['scripts/install-bench-review.sh'], {cwd: repo, env, encoding: 'utf8'})
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /dev\/README\.md.*BENCHMARK_X_CHECKOUT/)

  const checkoutEnv = {...env, BENCHMARK_X_CHECKOUT: root}
  for (const [command, args] of [
    ['sh', ['scripts/install-bench-review.sh']],
    [process.execPath, ['benchmarks/score-x/verify.mjs']],
  ]) {
    const result = spawnSync(command, args, {cwd: repo, env: checkoutEnv, encoding: 'utf8'})
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /BENCHMARK_X_CHECKOUT.*固定版本/)
    assert.equal(result.stdout, '')
  }

  writeFileSync(join(root, skill, 'scripts', 'extra.mjs'), '// untracked\n')
  assert.throws(() => resolveBenchReview(root, head), /本機異動/)
  rmSync(join(root, skill, 'scripts', 'open.sh'))
  assert.throws(() => resolveBenchReview(root, head), /缺少入口.*open\.sh/)
})
