#!/bin/sh
set -eu

cd -P -- "$(dirname -- "$0")/.."
exec node --input-type=module - "$@" <<'JS'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const managedBySync = ['ai-x', 'crew-x', 'grill-me', 'say-x']
const allowed = [...managedBySync, 'handoff', 'score-x', 'zero-x']
const args = process.argv.slice(2)
const deploy = args[0] === '--deploy'
const [, checkout, revision, enrollment] = args
if (deploy
  ? args.length < 3 || args.length > 4 || !/^[a-f0-9]{40}$/.test(revision) ||
    (enrollment !== undefined && enrollment !== '--adopt')
  : args.length > 1 || (args.length === 1 && !allowed.includes(args[0]))) {
  console.error(`Usage: scripts/install.sh [${allowed.join('|')}] or --deploy <checkout> <commit> [--adopt]`)
  process.exit(2)
}

const selected = deploy ? managedBySync : args.length === 0 ? allowed : args
const source = deploy ? join(realpathSync(checkout), 'skills') : resolve('skills')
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
const receiptPath = join(lockDir, '.skill-x-deployment.json')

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

function sameSource(record) {
  return record?.sourceType === 'local' && record.source === source &&
    record.sourceUrl === source && record.installMode === 'copy'
}

function readJson(path, fallback) {
  const stat = statIfPresent(path)
  if (!stat) return fallback
  if (!stat.isFile()) throw new Error(`Expected a regular file: ${path}`)
  return JSON.parse(readFileSync(path, 'utf8'))
}

function checkAliases(name) {
  for (const base of new Set(extraTargets.map((dir) => resolve(dir)))) {
    const alias = join(base, name)
    if (alias !== join(target, name) && statIfPresent(alias)) throw new Error(`Conflicting skill at ${alias}`)
  }
}

function runSkills(location, names, options = {}) {
  const result = spawnSync('npx', ['--yes', 'skills@1.11.0', 'add', location,
    '--global', '--agent', 'codex', 'opencode', '--skill', ...names,
    '--copy', '--yes', '--no-config'], { stdio: 'inherit', ...options })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error('Skills CLI installation failed.')
}

function deploySkills() {
  const head = spawnSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' })
  if (head.status !== 0 || head.stdout.trim() !== revision) throw new Error('Deployment checkout does not match the requested commit.')
  const receipt = readJson(receiptPath, { managed: [] })
  if (!Array.isArray(receipt.managed) || !receipt.managed.every((name) => managedBySync.includes(name))) {
    throw new Error('Invalid skill-x deployment receipt.')
  }
  const marker = statIfPresent(receiptPath)
  const sourceStat = statIfPresent(source)
  if (sourceStat && !sourceStat.isDirectory()) throw new Error('Expected a regular skills source directory.')
  if (!marker && enrollment !== '--adopt') throw new Error('First deployment requires explicit --adopt enrollment.')
  const manifest = readFileSync(join(checkout, 'README.md'), 'utf8')
  const listed = new Set([...manifest.matchAll(/^\|\s*`([a-z][a-z0-9-]*)`\s*\|/gm)].map((match) => match[1]))
  const lock = readJson(lockPath, { version: 3, skills: {} })
  if (!lock.skills || typeof lock.skills !== 'object' || Array.isArray(lock.skills)) {
    throw new Error(`Invalid Skills CLI lock file: ${lockPath}`)
  }
  const expected = new Map()
  const replacements = []
  const removals = []
  for (const name of selected) {
    if (!listed.has(name) && !statIfPresent(join(source, name)) && !receipt.managed.includes(name)) continue
    checkAliases(name)
    const record = lock.skills[name]
    if (record && !sameSource(record)) throw new Error(`Different installation source for ${name}`)
    const path = join(target, name)
    const existing = statIfPresent(path)
    if (existing && !existing.isDirectory()) throw new Error(`Expected a regular directory: ${path}`)
    if (existing && marker && !receipt.managed.includes(name)) throw new Error(`Unmanaged installation at ${path}`)
    const installed = existing && hashSkill(path)
    const incoming = statIfPresent(join(source, name))
    if (!listed.has(name) && !incoming) {
      removals.push(name)
      continue
    }
    if (!listed.has(name) || !incoming?.isDirectory()) throw new Error(`README and skill directory disagree for ${name}`)
    const hash = hashSkill(join(source, name))
    expected.set(name, hash)
    if (hash !== installed || !sameSource(record) || record.skillFolderHash !== hash) replacements.push(name)
  }
  if (!expected.size && !receipt.managed.length) throw new Error('No supported skills found at the deployment revision.')
  if (!replacements.length && !removals.length && receipt.revision === revision) return

  mkdirSync(target, { recursive: true })
  const stage = mkdtempSync(join(target, '..', '.skill-x-stage-'))
  const oldCopies = new Map()
  const published = []
  const oldLock = statIfPresent(lockPath) && readFileSync(lockPath)
  let lockWritten = false
  let preserveStage = false
  try {
    if (replacements.length) {
      const stageState = join(stage, 'state')
      runSkills(source, replacements, { env: { ...process.env,
        HOME: stage, XDG_STATE_HOME: stageState, XDG_CONFIG_HOME: join(stage, 'config'),
        CODEX_HOME: join(stage, '.codex'), npm_config_cache: process.env.npm_config_cache || join(home, '.npm'),
      } })
      const stagedLock = readJson(join(stageState, 'skills', '.skill-lock.json'))
      lock.version = stagedLock.version
      for (const name of replacements) {
        const record = stagedLock.skills[name]
        if (!sameSource(record) || record.skillFolderHash !== expected.get(name) ||
            hashSkill(join(stage, '.agents', 'skills', name)) !== expected.get(name)) {
          throw new Error(`Could not verify staged installation of ${name}`)
        }
        lock.skills[name] = record
      }
    }
    for (const name of removals) delete lock.skills[name]
    for (const name of [...replacements, ...removals]) {
      const path = join(target, name)
      if (statIfPresent(path)) {
        const previous = join(stage, `old-${name}`)
        renameSync(path, previous)
        oldCopies.set(path, previous)
      }
      if (expected.has(name)) {
        renameSync(join(stage, '.agents', 'skills', name), path)
        published.push(path)
      }
    }
    for (const [name, hash] of expected) {
      if (hashSkill(join(target, name)) !== hash) throw new Error(`Could not verify deployed ${name}`)
    }
    atomicWrite(lockPath, JSON.stringify(lock, null, 2))
    lockWritten = true
    atomicWrite(receiptPath, JSON.stringify({ revision, managed: [...expected.keys()] }))
  } catch (error) {
    try {
      for (const path of published) rmSync(path, { recursive: true })
      for (const [path, previous] of oldCopies) renameSync(previous, path)
      if (lockWritten) restoreFile(lockPath, oldLock)
    } catch (rollback) {
      preserveStage = true
      throw new Error(`${error.message}. Rollback failed: ${rollback.message}. Previous copies are in ${stage}`)
    }
    throw error
  } finally {
    if (!preserveStage) rmSync(stage, { recursive: true, force: true })
  }
}

function atomicWrite(path, content) {
  const temp = `${path}.skill-x-new`
  writeFileSync(temp, content, { mode: 0o600, flag: 'wx' })
  try {
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}

function restoreFile(path, previous) {
  if (previous) atomicWrite(path, previous)
  else rmSync(path)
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
    checkAliases(name)

    const record = records[name]
    const managed = sameSource(record)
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

  runSkills('./skills', selected)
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
    if (deploy) deploySkills()
    else install()
  } finally {
    rmdirSync(guard)
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
JS
