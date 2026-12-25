import {spawnSync} from 'node:child_process'
import {lstatSync, realpathSync} from 'node:fs'
import {isAbsolute, join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const revision = 'f438487fd59b671d506afd7cbeacaa08e723ff1f'
const project = fileURLToPath(new URL('..', import.meta.url))
const localScoring = join(project, 'benchmarks/score-x/lib')
const skill = 'dev/skills/bench-review'
const installer = 'scripts/install-bench-review.sh'
const entries = [installer, `${skill}/scripts/open.sh`, `${skill}/scripts/suite.mjs`, `${skill}/scripts/review.mjs`]

export function resolveBenchReview(checkout, expected = revision) {
  if (checkout === undefined) return localScoring
  const error = message => new Error(`BENCHMARK_X_CHECKOUT：${message}`)
  if (!isAbsolute(checkout)) throw error('請指定已下載的 benchmark-x checkout 絕對路徑。')
  let root
  try {
    root = realpathSync(checkout)
  } catch {
    throw error('路徑無法讀取。請核對已下載的 benchmark-x checkout 路徑與權限。')
  }

  const git = (...args) => {
    const result = spawnSync('git', ['--no-optional-locks', '-c', 'core.hooksPath=/dev/null',
      '-c', 'core.fsmonitor=false', '-C', root, ...args], {
      encoding: 'utf8', env: {...process.env, GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0'},
    })
    if (result.status !== 0) throw error('無法核對本機 Git 版本。請確認 Git 可用且路徑指向完整的 checkout 根目錄。')
    return result.stdout.replace(/\n$/, '')
  }

  if (git('rev-parse', '--show-toplevel') !== root) throw error('請指定 checkout 根目錄。')
  const head = git('rev-parse', '--verify', 'HEAD')
  if (head !== expected) throw error(`HEAD 為 ${head}。請使用固定版本 ${expected} 的本機 checkout。`)
  for (const entry of entries) {
    if (!lstatSync(join(root, entry), {throwIfNoEntry: false})?.isFile()) {
      throw error(`缺少入口 ${entry}。請改用完整的固定版本 checkout。`)
    }
  }
  if (git('status', '--porcelain=v1', '--untracked-files=all', '--ignored=matching', '--', installer, skill)) {
    throw error('安裝腳本或 bench-review 檔案有本機異動。請改用乾淨的固定版本 checkout。')
  }
  return join(root, skill)
}

async function importBenchReview() {
  const checkout = process.env.BENCHMARK_X_CHECKOUT
  const folder = checkout === undefined ? localScoring : join(resolveBenchReview(checkout), 'scripts')
  return Promise.all(['suite.mjs', 'review.mjs'].map(entry =>
    import(pathToFileURL(join(folder, entry)).href)))
}

let modules
export function loadBenchReview() {
  modules ??= importBenchReview()
  return modules
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.argv.length > 2) throw new Error('固定版安裝請執行 scripts/install-bench-review.sh，不加參數。舊副本請先確認來源，再備份並移出 skills 目錄。')
    if (process.env.BENCHMARK_X_CHECKOUT === undefined) {
      throw new Error('請依 dev/README.md 取得固定版 benchmark-x，將 BENCHMARK_X_CHECKOUT 指向已下載的 checkout 絕對路徑，再重跑安裝。')
    }
    const folder = resolveBenchReview(process.env.BENCHMARK_X_CHECKOUT)
    const script = join(folder, '../../..', installer)
    const result = spawnSync('sh', [script, project], {stdio: 'inherit'})
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
