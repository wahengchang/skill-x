import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const helper = join(dirname(fileURLToPath(import.meta.url)), 'sync-host.sh')
const directory = join(homedir(), 'Library', 'Application Support', 'skill-x')
const statusPath = join(directory, 'coordinator.json')
const logPath = join(directory, 'sync.log')
const guard = join(directory, 'coordinator.lock')
const remote = 'm2'
const orca = process.env.SKILL_X_ORCA || '/usr/local/bin/orca'
const [mode, enrollment, ...rest] = process.argv.slice(2)
const adopt = enrollment === '--adopt' ? [enrollment] : []

function readStatus() {
  try {
    return JSON.parse(readFileSync(statusPath, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
}

function saveStatus(status) {
  const pending = `${statusPath}.${process.pid}`
  writeFileSync(pending, JSON.stringify(status), { flag: 'wx', mode: 0o600 })
  renameSync(pending, statusPath)
}

async function command(program, args, timeout) {
  try {
    return await execute(program, args, { timeout, maxBuffer: 1024 * 1024 })
  } catch (error) {
    throw new Error(String(error.stderr?.trim() || error.stdout?.trim() || error.message).slice(-1800))
  }
}

async function orcaRemote(args, timeout = 12000) {
  const { stdout } = await command(orca, ['--environment', remote, ...args, '--json'], timeout)
  const result = JSON.parse(stdout)
  if (!result.ok) throw new Error(result.error?.message || 'Orca could not complete the remote command.')
  return result.result
}

async function mainRevision() {
  const { stdout } = await command(helper, ['--head'], 20000)
  const sha = stdout.trim()
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('GitHub did not return the main commit.')
  return sha
}

async function applyRemote(sha) {
  let runtime
  try {
    runtime = await orcaRemote(['status'])
  } catch (error) {
    return { error: error.message, offline: true }
  }
  if (!runtime.runtime.reachable) return { error: 'M2 Orca runtime is unreachable.', offline: true }

  const { worktrees } = await orcaRemote(['worktree', 'list'])
  const candidates = worktrees.filter((workspace) => workspace.isMainWorktree &&
    workspace.path.endsWith('/projects/skill-x'))
  if (candidates.length !== 1) throw new Error('Could not identify the main skill-x workspace on M2.')

  const marker = `SKILL_X_${randomBytes(8).toString('hex')}`
  // Use M2's own home directory. Only the verified SHA and an explicit enrollment flag are interpolated.
  const body = `"$HOME/Library/Application Support/skill-x/bin/sync-host.sh" --apply ${sha} ${adopt.join(' ')}
result=$?
printf '\\n${marker} %s\\n' "$result"`
  const { terminal: { handle } } = await orcaRemote(['terminal', 'create',
    '--worktree', `path:${candidates[0].path}`, '--title', 'Skill Sync', '--command', body], 25000)
  let finished = false
  try {
    const deadline = Date.now() + 90000
    while (Date.now() < deadline) {
      const { terminal } = await orcaRemote(['terminal', 'read', '--terminal', handle, '--screen', '--limit', '80'])
      const line = terminal.tail?.find((item) => item.startsWith(`${marker} `))
      finished = Boolean(line) || terminal.status === 'exited'
      if (line === `${marker} 0`) return { sha }
      if (line) {
        const index = terminal.tail.indexOf(line)
        const details = terminal.tail.slice(Math.max(0, index - 8), index)
        return { error: details.filter(Boolean).join('\n').slice(-1400) || 'M2 installer exited unsuccessfully.' }
      }
      if (finished) return { error: 'M2 terminal exited before reporting the installation result.' }
      await setTimeout(2000)
    }
    return { error: 'Timed out waiting for the M2 installer.' }
  } finally {
    if (finished) await orcaRemote(['terminal', 'close', '--terminal', handle], 10000).catch(() => {})
  }
}

async function sync(status) {
  const sha = await mainRevision()
  const results = {}
  for (const [host, apply] of [
    ['mini', async () => {
      await command(helper, ['--apply', sha, ...adopt], 85000)
      return { sha }
    }],
    ['m2', () => applyRemote(sha)],
  ]) {
    const previous = status[host] || {}
    if (previous.sha === sha) {
      results[host] = { sha, skipped: true }
      continue
    }
    let result
    try {
      result = await apply()
    } catch (error) {
      result = { error: error.message }
    }
    if (result.sha) {
      status[host] = { sha }
    } else {
      const failures = result.offline ? (previous.offline || 0) + 1 : 0
      const kind = result.offline ? 'offline' : 'apply'
      const notify = (!result.offline || failures >= 3) && previous.alerted !== kind
      if (notify) console.log(`ATTENTION ${host}: ${result.error}`)
      status[host] = { ...previous, offline: failures, alerted: notify ? kind : previous.alerted }
    }
    results[host] = result
    saveStatus(status)
  }
  appendFileSync(logPath, `${JSON.stringify({ time: new Date().toISOString(), sha, ...results })}\n`, { mode: 0o600 })
  console.log(`Mini: ${status.mini?.sha || 'pending'} | M2: ${status.m2?.sha || 'pending'}`)
  if (Object.values(results).some((result) => result.error)) process.exitCode = 1
}

try {
  if (rest.length || (mode !== '--run' && mode !== '--check') ||
      (enrollment !== undefined && !(mode === '--run' && adopt.length))) {
    throw new Error('Usage: sync-host.sh --check | --run [--adopt]')
  }
  if (mode === '--check') {
    const sha = await mainRevision()
    const status = readStatus()
    process.exitCode = status.mini?.sha === sha && status.m2?.sha === sha ? 1 : 0
  } else {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    try {
      mkdirSync(guard)
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      console.log('A sync run already holds the coordinator lock.')
      process.exit(0)
    }
    try {
      await sync(readStatus())
    } finally {
      rmdirSync(guard)
    }
  }
} catch (error) {
  console.error(`ATTENTION: ${error.message}`)
  process.exitCode = mode === '--check' ? 0 : 1
}
