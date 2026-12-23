import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promptOf } from '../ui/prompt.js'
import { createApp, listen, revisionOf, SHARED } from './http.mjs'
import { Rewriter } from './rewrite.mjs'
import { Suite, suites, UserError } from './suite.mjs'

const STATIC = {
  '/': ['ui/index.html', 'text/html'],
  '/app.js': ['ui/app.js', 'text/javascript'],
  '/list.js': ['ui/list.js', 'text/javascript'],
  '/prompt.js': ['ui/prompt.js', 'text/javascript'],
  ...SHARED,
}
const revisionId = revisionOf(['scripts/server.mjs', 'scripts/suite.mjs', 'scripts/rewrite.mjs'], STATIC)

// 整個專案的題組。每次請求都重讀檔案，只有重寫工作需要留在記憶體。
export const library = root => ({ names: () => suites(root), open: name => {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name ?? '')) throw new UserError('Question set not found', 404)
  try { return new Suite(root, name) } catch (error) { throw error.code === 404 ? new UserError('Question set not found', 404) : error }
} })

// 可傳入整個專案的 library，或單一題組。backups 是備份目錄，或依題組名稱回傳目錄的函式；沒有就停用重寫。
export function createServer(source, { token, onStop = () => {}, ask, backups, version = revisionId } = {}) {
  const single = !source.names, names = () => single ? [source.name] : source.names()
  const rewriters = new Map()
  const rewriterFor = suite => {
    if (!rewriters.has(suite.name)) rewriters.set(suite.name, new Rewriter(suite, { ask, backups: typeof backups === 'function' ? backups(suite.name) : backups }))
    return rewriters.get(suite.name)
  }
  const pick = name => {
    if (!single) return source.open(name)
    if (name !== null && name !== source.name) throw new UserError('Question set not found', 404)
    return source
  }
  const cancelAll = () => { for (const each of rewriters.values()) each.cancel() }
  const outline = (suite, scores = false) => suite.cases().map(item => ({
    id: item.id, group: item.group,
    answers: suite.answers(item).map(({ n, meta, stale, problems }) => ({ n, status: meta.status, stale, wrong: problems.length > 0, ...(scores && { score: meta.score ?? null }) })),
  }))
  const api = async (request, url, body) => {
    const route = `${request.method} ${url.pathname}`
    if (route === 'GET /api/suites') {
      // 一個題組壞了只影響自己那一段。
      return names().map(name => {
        try {
          const suite = pick(name), titles = new Map(suite.cases().map(({ id, question }) => [id, question.slice(0, 300)]))
          return { suite: name, cases: outline(suite, true).map(item => ({ ...item, question: titles.get(item.id) })) }
        } catch (error) {
          if (!(error instanceof UserError)) console.error(error)
          return { suite: name, error: error instanceof UserError ? error.message : 'Read failed: ' + (error.code ?? error.name) }
        }
      })
    }
    const suite = pick(url.searchParams.get('suite')), rewriter = rewriterFor(suite)
    if (route === 'GET /api/suite') return { suite: suite.name, rewrite: Boolean(rewriter.backups), cases: outline(suite) }
    if (route === 'GET /api/case') {
      const item = suite.case(url.searchParams.get('id'))
      const shared = item.source ? suite.cases().filter(other => other.source === item.source).map(other => other.id) : []
      return { ...item, prompt: promptOf(item), shared, answers: suite.answers(item) }
    }
    if (route === 'PUT /api/answer') {
      const input = await body()
      if (rewriter.busy(input.id)) throw new UserError('This question is being rewritten. Not saved', 409)
      return suite.save(input.id, input.n, input)
    }
    if (route === 'GET /api/rewrite') return rewriter.status()
    if (route === 'POST /api/rewrite') return rewriter.start(await body())
    if (route === 'POST /api/rewrite/cancel') { rewriter.cancel(); return { ok: true } }
    if (route === 'POST /api/rewrite/undo') return rewriter.undo()
    throw new UserError('Unknown action', 404)
  }

  const app = createApp({ files: STATIC, api, token, version, onStop: () => { cancelAll(); onStop() } })
  return { ...app, rewriter: single ? rewriterFor(source) : { cancel: cancelAll } }
}

export const preferredPort = (root, name) => 20000 + createHash('sha256').update(`${root}\0${name}`).digest().readUInt16BE(0) % 12000

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [root, name, mode, ...args] = process.argv.slice(2)
  try {
    if (mode === '--check') {
      const report = new Suite(root, name).check()
      for (const line of report.errors) console.log('錯誤  ' + line)
      for (const line of report.notes) console.log('注意  ' + line)
      console.log(`${report.total} 份答案，已定稿 ${report.confirmed}，格式錯誤 ${report.errors.length}`)
      process.exitCode = report.errors.length ? 1 : 0
    } else if (mode === '--ready') {
      const [caseId] = args
      if (args.length > 1 || caseId === '') throw new UserError('用法：--ready [題號]')
      console.log(JSON.stringify(new Suite(root, name).ready({ caseId }), null, 2))
    } else {
      // backups 是 git 目錄內的路徑開頭，空白代表 git 讀不到。它也算在版本內，git 恢復後會自動換成新服務。
      const [backups, stateFile] = args, mark = revisionId + (backups ? '' : '-nogit')
      if (mode === '--version') {
        if (name) new Suite(root, name).cases()
        else if (!suites(root).length) throw new UserError('benchmarks/ 內還沒有可以評分的題組')
        console.log(mark)
        process.exit(0)
      }
      if (mode !== '--serve' || !stateFile) throw new UserError('請用 open.sh 開啟')
      const stop = () => { rewriter.cancel(); try { fs.rmSync(stateFile, { force: true }) } finally { process.exit(0) } }
      const { server, token, rewriter } = createServer(library(root), { onStop: () => stop(), version: mark,
        backups: suite => backups ? `${backups}-${suite}.backup` : undefined })
      process.on('SIGINT', stop).on('SIGTERM', stop)
      listen(server, token, preferredPort(root, ''), stateFile)
    }
  } catch (error) {
    console.error(error instanceof UserError ? error.message : error)
    process.exitCode = 1
  }
}
