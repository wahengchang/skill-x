#!/bin/sh
set -eu

cd -P -- "$(dirname -- "$0")/.."
exec node --input-type=module - "$@" <<'JS'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const allowed = ['ai-x', 'crew-x', 'grill-me', 'say-x']
const args = process.argv.slice(2)
if (args.length > 1 || (args.length === 1 && !allowed.includes(args[0]))) {
  console.error('Usage: scripts/install.sh [ai-x|crew-x|grill-me|say-x]')
  process.exit(2)
}

const selected = args.length === 0 ? allowed : args
const source = resolve('skills')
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

function hashSkill(directory) {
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
  files.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
  const hash = createHash('sha256')
  for (const path of files) {
    const raw = readFileSync(join(directory, path))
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
    if (!statIfPresent(path)) continue
    if (!managed) throw new Error(`Unknown installation at ${path}`)
    const installedHash = hashSkill(path)
    if (installedHash !== record.skillFolderHash) throw new Error(`Installed files have changed at ${path}`)
    if (installedHash !== sourceHash) updates.push(path)
  }
  confirmUpdates(updates)

  const result = spawnSync('npx', ['--yes', 'skills@1.11.0', 'add', './skills',
    '--global', '--agent', 'codex', 'opencode', '--skill', ...selected,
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
