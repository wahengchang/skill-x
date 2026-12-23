import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import * as fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promptOf } from '../ui/prompt.js'
import { Rewriter } from './rewrite.mjs'
import { Suite, suites, UserError } from './suite.mjs'

const HERE = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const STATIC = {
  '/': ['ui/index.html', 'text/html'],
  '/app.js': ['ui/app.js', 'text/javascript'],
  '/list.js': ['ui/list.js', 'text/javascript'],
  '/store.js': ['ui/store.js', 'text/javascript'],
  '/render.js': ['ui/render.js', 'text/javascript'],
  '/prompt.js': ['ui/prompt.js', 'text/javascript'],
  '/style.css': ['ui/style.css', 'text/css'],
  '/diagram.html': ['ui/diagram.html', 'text/html'],
  '/diagram.js': ['ui/diagram.js', 'text/javascript'],
  '/mermaid.js': ['vendor/mermaid/mermaid.min.js', 'text/javascript'],
  '/markdown-it.mjs': ['vendor/markdown-it/markdown-it.esm.min.mjs', 'text/javascript'],
}
const revision = createHash('sha256')
for (const file of ['scripts/server.mjs', 'scripts/suite.mjs', 'scripts/rewrite.mjs', ...Object.values(STATIC).map(([file]) => file).filter(f => f.startsWith('ui/'))]) {
  revision.update(fs.readFileSync(path.join(HERE, file)))
}
const revisionId = revision.digest('hex')
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
}
// 圖表在隔離的 iframe 內繪製：沒有同源權限，也不能連線。
const diagramPolicy = host => `sandbox allow-scripts; default-src 'none'; script-src http://${host}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors http://${host}`
const IDLE_MS = 2 * 60 * 60 * 1000

// 整個專案的題組。每次請求都重讀檔案，只有重寫工作需要留在記憶體。
export const library = root => ({ names: () => suites(root), open: name => {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name ?? '')) throw new UserError('Question set not found', 404)
  try { return new Suite(root, name) } catch (error) { throw error.code === 404 ? new UserError('Question set not found', 404) : error }
} })

// 可傳入整個專案的 library，或單一題組。backups 是備份目錄，或依題組名稱回傳目錄的函式；沒有就停用重寫。
export function createServer(source, { token = randomBytes(24).toString('hex'), onStop = () => {}, ask, backups, version = revisionId } = {}) {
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
  let last = Date.now()
  const same = value => typeof value === 'string' && value.length === token.length && timingSafeEqual(Buffer.from(value), Buffer.from(token))

  const body = async request => {
    if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) throw new UserError('Only JSON is accepted', 415)
    let size = 0
    const chunks = []
    for await (const chunk of request) {
      size += chunk.length
      if (size > 2_000_000) throw new UserError('Content is too large', 413)
      chunks.push(chunk)
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new UserError('Invalid JSON') }
  }

  const api = async (request, url) => {
    const route = `${request.method} ${url.pathname}`
    if (route === 'POST /api/ping') return { ok: true, version }
    if (route === 'POST /api/stop') { cancelAll(); setTimeout(onStop, 50); return { ok: true } }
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
      const input = await body(request)
      if (rewriter.busy(input.id)) throw new UserError('This question is being rewritten. Not saved', 409)
      return suite.save(input.id, input.n, input)
    }
    if (route === 'GET /api/rewrite') return rewriter.status()
    if (route === 'POST /api/rewrite') return rewriter.start(await body(request))
    if (route === 'POST /api/rewrite/cancel') { rewriter.cancel(); return { ok: true } }
    if (route === 'POST /api/rewrite/undo') return rewriter.undo()
    throw new UserError('Unknown action', 404)
  }

  const server = http.createServer(async (request, response) => {
    const send = (code, type, data, extra) => { response.writeHead(code, { ...HEADERS, ...extra, 'Content-Type': type + '; charset=utf-8' }); response.end(data) }
    const json = (code, data) => send(code, 'application/json', JSON.stringify(data))
    try {
      const host = `127.0.0.1:${server.address().port}`
      if (request.headers.host !== host) throw new UserError('Request origin not allowed', 403)
      if (request.headers.origin !== undefined && request.headers.origin !== 'http://' + host) throw new UserError('Request origin not allowed', 403)
      const url = new URL(request.url, 'http://' + host)
      if (url.pathname.startsWith('/api/')) {
        if (!same(request.headers['x-token'])) throw new UserError('Session expired. Reopen it with $bench-review', 403)
        if (request.method !== 'GET' && request.headers.origin === undefined) throw new UserError('Request origin not allowed', 403)
        last = Date.now()
        return json(200, await api(request, url))
      }
      const file = request.method === 'GET' && Object.hasOwn(STATIC, url.pathname) && STATIC[url.pathname]
      if (!file) throw new UserError('Page not found', 404)
      send(200, file[1], fs.readFileSync(path.join(HERE, file[0])), url.pathname === '/diagram.html' ? { 'Content-Security-Policy': diagramPolicy(host) } : {})
    } catch (error) {
      if (!(error instanceof UserError)) console.error(error)
      json(error instanceof UserError ? error.code : 500, { error: error instanceof UserError ? error.message : 'Read or write failed: ' + (error.code ?? error.name), ...error.data })
    }
  })
  const timer = setInterval(() => { if (Date.now() - last > IDLE_MS) onStop() }, 60_000)
  timer.unref()
  return { server, token, rewriter: single ? rewriterFor(source) : { cancel: cancelAll } }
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
      // 每個專案用固定埠號，瀏覽器才能找回上次暫存的修改；被占用時改用任意埠號。
      server.once('error', error => {
        if (error.code !== 'EADDRINUSE') throw error
        server.listen(0, '127.0.0.1')
      })
      server.listen(preferredPort(root, ''), '127.0.0.1')
      server.on('listening', () => {
        const base = `http://127.0.0.1:${server.address().port}`
        fs.rmSync(stateFile, { force: true })
        fs.writeFileSync(stateFile, `${base}\n${token}\n`, { mode: 0o600, flag: 'wx' })
      })
    }
  } catch (error) {
    console.error(error instanceof UserError ? error.message : error)
    process.exitCode = 1
  }
}
