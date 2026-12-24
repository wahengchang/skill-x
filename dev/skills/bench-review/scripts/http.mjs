// 本機服務的共用外殼：登入憑證、來源檢查、靜態檔與閒置停止。各頁面只提供自己的檔案清單和 api。
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import * as fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { UserError } from './suite.mjs'

const HERE = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const SHARED = {
  '/page.js': ['ui/page.js', 'text/javascript'],
  '/store.js': ['ui/store.js', 'text/javascript'],
  '/render.js': ['ui/render.js', 'text/javascript'],
  '/style.css': ['ui/style.css', 'text/css'],
  '/diagram.html': ['ui/diagram.html', 'text/html'],
  '/diagram.js': ['ui/diagram.js', 'text/javascript'],
  '/mermaid.js': ['vendor/mermaid/mermaid.min.js', 'text/javascript'],
  '/markdown-it.mjs': ['vendor/markdown-it/markdown-it.esm.min.mjs', 'text/javascript'],
}
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
}
// 圖表在隔離的 iframe 內繪製：沒有同源權限，也不能連線。
const diagramPolicy = host => `sandbox allow-scripts; default-src 'none'; script-src http://${host}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors http://${host}`
const IDLE_MS = 2 * 60 * 60 * 1000

// 程式或介面改過就換版本，open.sh 會據此換掉舊服務。
export function revisionOf(scripts, files) {
  const revision = createHash('sha256')
  for (const file of ['scripts/http.mjs', ...scripts, ...Object.values(files).map(([file]) => file).filter(file => file.startsWith('ui/'))]) revision.update(fs.readFileSync(path.join(HERE, file)))
  return revision.digest('hex')
}

export function createApp({ files, api, token = randomBytes(24).toString('hex'), version, onStop = () => {} }) {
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

  const answer = async (request, url) => {
    const route = `${request.method} ${url.pathname}`
    if (route === 'POST /api/ping') return { ok: true, version }
    if (route === 'POST /api/stop') { setTimeout(onStop, 50); return { ok: true } }
    return api(request, url, () => body(request))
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
        return json(200, await answer(request, url))
      }
      const file = request.method === 'GET' && Object.hasOwn(files, url.pathname) && files[url.pathname]
      if (!file) throw new UserError('Page not found', 404)
      send(200, file[1], fs.readFileSync(path.join(HERE, file[0])), url.pathname === '/diagram.html' ? { 'Content-Security-Policy': diagramPolicy(host) } : {})
    } catch (error) {
      if (!(error instanceof UserError)) console.error(error)
      json(error instanceof UserError ? error.code : 500, { error: error instanceof UserError ? error.message : 'Read or write failed: ' + (error.code ?? error.name), ...error.data })
    }
  })
  const timer = setInterval(() => { if (Date.now() - last > IDLE_MS) onStop() }, 60_000)
  timer.unref()
  return { server, token }
}

// 固定埠號讓瀏覽器找回上次暫存的修改；被占用時改用任意埠號。狀態檔含本次密碼，只有自己能讀。
export function listen(server, token, port, stateFile) {
  server.once('error', error => {
    if (error.code !== 'EADDRINUSE') throw error
    server.listen(0, '127.0.0.1')
  })
  server.on('listening', () => {
    fs.rmSync(stateFile, { force: true })
    fs.writeFileSync(stateFile, `http://127.0.0.1:${server.address().port}\n${token}\n`, { mode: 0o600, flag: 'wx' })
  })
  server.listen(port, '127.0.0.1')
}
