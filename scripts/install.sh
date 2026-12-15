#!/bin/sh
set -eu

cd -P -- "$(dirname -- "$0")/.."
exec node --input-type=module - "$@" <<'JS'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const allowed = ['ai-x', 'crew-x', 'grill-me', 'say-x']
const args = process.argv.slice(2)
const deploy = args[0] === '--deploy'
const deploymentSource = deploy ? args.splice(0, 2)[1] : undefined
const adoptLegacy = deploy && args[0] === '--adopt-legacy'
if (adoptLegacy) args.shift()
if (deploy && (!deploymentSource || deploymentSource.startsWith('--') || args.length)) {
  console.error('Usage: scripts/install.sh --deploy <skills directory> [--adopt-legacy]')
  process.exit(2)
}
if (args.length > 1 || (args.length === 1 && !allowed.includes(args[0]))) {
  console.error('Usage: scripts/install.sh [ai-x|crew-x|grill-me|say-x]')
  process.exit(2)
}

const selected = args.length === 0 ? allowed : args
const source = realpathSync(deploymentSource ?? 'skills')
const home = homedir()
// Skills CLI 1.11.0 uses this shared global directory for Codex and OpenCode.
const target = join(home, '.agents', 'skills')
const extraTargets = [
  join(process.env.CODEX_HOME?.trim() || join(home, '.codex'), 'skills'),
  join(process.env.XDG_CONFIG_HOME?.trim() || join(home, '.config'), 'opencode', 'skills'),
]
const lockDir = process.env.XDG_STATE_HOME
  ? join(process.env.XDG_STATE_HOME, 'skills')
  : join(home, '.agents')
const lockPath = join(lockDir, '.skill-lock.json')

function statIfPresent(path) {
  try {
    return lstatSync(path)
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw error
  }
}

function hashSkill(directory, legacyName) {
  if (!lstatSync(directory).isDirectory()) throw new Error(`Expected a regular directory: ${directory}`)
  const files = []
  function collect(relative) {
    for (const entry of readdirSync(join(directory, relative), { withFileTypes: true })) {
      const path = join(relative, entry.name)
      if (entry.isDirectory()) collect(path)
      else if (entry.isFile()) files.push(path)
      else throw new Error(`Unexpected link or special file: ${join(directory, path)}`)
    }
  }
  collect('')
  const entries = new Map(files.map((path) => [path, readFileSync(join(directory, path))]))
  if (legacyName === 'ai-x' && !entries.has('references/work-documents.md')) {
    const link = '../draft-to-work/references/work-documents.md'
    const skill = entries.get('SKILL.md')?.toString('utf8')
    const reference = join(target, 'draft-to-work', 'references', 'work-documents.md')
    if (skill?.includes(link) && statIfPresent(reference)?.isFile()) {
      entries.set('SKILL.md', Buffer.from(skill.replace(link, 'references/work-documents.md')))
      entries.set('references/work-documents.md', readFileSync(reference))
    }
  }
  if (legacyName === 'crew-x' && entries.has('LICENSE') && !entries.has('references/LICENSE.md')) {
    entries.set('references/LICENSE.md', entries.get('LICENSE'))
    entries.delete('LICENSE')
  }

  const hash = createHash('sha256')
  const paths = [...entries.keys()].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
  for (const path of paths) {
    const raw = entries.get(path)
    const content = raw.includes(0) || !raw.includes('\r\n')
      ? raw : Buffer.from(raw.toString('latin1').replaceAll('\r\n', '\n'), 'latin1')
    hash.update(path).update('\0').update(String(content.length)).update('\0').update(content)
  }
  return hash.digest('hex')
}

function confirmUpdates(paths) {
  if (!paths.length) return
  console.error(`Replace the installed copies at these paths?\n${paths.join('\n')}\nType yes to continue:`)
  // The program itself is read on stdin, so use the user's terminal for approval.
  let tty
  try {
    tty = openSync('/dev/tty', 'r')
    const input = Buffer.alloc(32)
    const length = readSync(tty, input)
    if (input.subarray(0, length).toString().trim() === 'yes') return
  } catch {
    // Without an interactive terminal, leave the installed copies in place.
  } finally {
    if (tty !== undefined) closeSync(tty)
  }
  throw new Error('Update cancelled.')
}

function install() {
  const existing = statIfPresent(lockPath)
  if (existing && !existing.isFile()) throw new Error(`Expected a regular lock file: ${lockPath}`)
  const records = existing ? JSON.parse(readFileSync(lockPath, 'utf8')).skills : {}
  if (!records || typeof records !== 'object') throw new Error(`Invalid Skills CLI lock file: ${lockPath}`)

  const updates = []
  const legacy = []
  const pending = []
  const expected = new Map()
  for (const name of selected) {
    const path = join(target, name)
    for (const base of new Set(extraTargets.map((dir) => resolve(dir)))) {
      const alias = join(base, name)
      if (alias !== path && statIfPresent(alias)) throw new Error(`Conflicting skill at ${alias}`)
    }

    const record = records[name]
    const managed = record?.sourceType === 'local' &&
      record.source === source && record.sourceUrl === source && record.installMode === 'copy'
    if (record && !managed) throw new Error(`A different source is recorded for ${name} in ${lockPath}`)

    const sourceHash = hashSkill(join(source, name))
    expected.set(path, sourceHash)
    if (!statIfPresent(path)) {
      pending.push(name)
      continue
    }
    if (!managed) {
      if (!adoptLegacy || hashSkill(path, name) !== sourceHash) {
        throw new Error(`Unknown or modified installation at ${path}`)
      }
      legacy.push(name)
      pending.push(name)
      continue
    }
    const installedHash = hashSkill(path)
    if (installedHash !== record.skillFolderHash) throw new Error(`Installed files have changed at ${path}`)
    if (installedHash !== sourceHash) {
      updates.push(path)
      pending.push(name)
    }
  }
  if (!deploy) confirmUpdates(updates)
  if (!pending.length) return

  const backups = new Map()
  try {
    if (legacy.length) {
      const backupRoot = join(target, '..', 'skill-x-backups')
      mkdirSync(backupRoot, { recursive: true, mode: 0o700 })
      const backup = mkdtempSync(join(backupRoot, 'legacy-'))
      console.log(`Backing up matching legacy skills to ${backup}`)
      for (const name of legacy) {
        const path = join(target, name)
        const saved = join(backup, name)
        renameSync(path, saved)
        backups.set(path, saved)
      }
    }

    const result = spawnSync('npx', ['--yes', 'skills@1.11.0', 'add', source,
      '--global', '--agent', 'codex', 'opencode', '--skill', ...pending,
      '--copy', '--yes', '--no-config'], { stdio: 'inherit' })
    if (result.error) throw result.error
    if (result.status !== 0) throw new Error('Skills CLI installation failed.')
    const installedRecords = JSON.parse(readFileSync(lockPath, 'utf8')).skills
    for (const name of selected) {
      const path = join(target, name)
      const record = installedRecords[name]
      if (hashSkill(path) !== expected.get(path) || record?.skillFolderHash !== expected.get(path) ||
          record.sourceType !== 'local' || record.source !== source || record.sourceUrl !== source ||
          record.installMode !== 'copy') {
        throw new Error(`Could not verify the installed copy and its source: ${path}`)
      }
    }
  } catch (error) {
    for (const [path, saved] of backups) {
      if (!statIfPresent(path)) renameSync(saved, path)
    }
    throw error
  }
}

try {
  mkdirSync(lockDir, { recursive: true })
  const guard = join(lockDir, '.skill-x-install')
  try {
    mkdirSync(guard)
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`Another installation holds ${guard}. If it was interrupted, check that it has stopped before removing the empty directory.`)
    throw error
  }
  try {
    install()
  } finally {
    rmdirSync(guard)
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
JS
