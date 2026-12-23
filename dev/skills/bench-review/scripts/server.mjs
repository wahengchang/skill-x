import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import * as fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promptOf } from '../ui/prompt.js'
import { Rewriter } from './rewrite.mjs'
import { Suite, UserError } from './suite.mjs'

const HERE = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const STATIC = {
  '/': ['ui/index.html', 'text/html'],
  '/app.js': ['ui/app.js', 'text/javascript'],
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
const version = revision.digest('hex')
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
}
// 圖表在隔離的 iframe 內繪製：沒有同源權限，也不能連線。
const diagramPolicy = host => `sandbox allow-scripts; default-src 'none'; script-src http://${host}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors http://${host}`
const IDLE_MS = 2 * 60 * 60 * 1000

export function createServer(suite, { token = randomBytes(24).toString('hex'), onStop = () => {}, ask, backups } = {}) {
  const rewriter = new Rewriter(suite, { ask, backups })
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
    if (route === 'GET /api/suite') {
      return {
        suite: suite.name,
        cases: suite.cases().map(item => ({
          id: item.id, group: item.group,
          answers: suite.answers(item).map(({ n, meta, stale, problems }) => ({ n, status: meta.status, stale, wrong: problems.length > 0 })),
        })),
      }
    }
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
    if (route === 'POST /api/ping') return { ok: true, version }
    if (route === 'POST /api/stop') { rewriter.cancel(); setTimeout(onStop, 50); return { ok: true } }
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
  return { server, token, rewriter }
}

export const preferredPort = (root, name) => 20000 + createHash('sha256').update(`${root}\0${name}`).digest().readUInt16BE(0) % 12000

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [root, name, mode, ...args] = process.argv.slice(2)
  try {
    if (mode === '--version') { console.log(version); process.exit(0) }
    const suite = new Suite(root, name)
    if (mode === '--ready') {
      const [caseId] = args
      if (args.length > 1 || caseId === '') throw new UserError('用法：--ready [題號]')
      console.log(JSON.stringify(suite.ready({ caseId }), null, 2))
    } else if (mode === '--check') {
      const report = suite.check()
      for (const line of report.errors) console.log('錯誤  ' + line)
      for (const line of report.notes) console.log('注意  ' + line)
      console.log(`${report.total} 份答案，已定稿 ${report.confirmed}，格式錯誤 ${report.errors.length}`)
      process.exitCode = report.errors.length ? 1 : 0
    } else {
      const [stateFile] = args
      suite.cases()
      const stop = () => { rewriter.cancel(); try { fs.rmSync(stateFile, { force: true }) } finally { process.exit(0) } }
      const { server, token, rewriter } = createServer(suite, { onStop: () => stop(), backups: stateFile.replace(/\.state$/, '') + '.backup' })
      process.on('SIGINT', stop).on('SIGTERM', stop)
      // 每個題組用固定埠號，瀏覽器才能找回上次暫存的修改；被占用時改用任意埠號。
      server.once('error', error => {
        if (error.code !== 'EADDRINUSE') throw error
        server.listen(0, '127.0.0.1')
      })
      server.listen(preferredPort(root, name), '127.0.0.1')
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
