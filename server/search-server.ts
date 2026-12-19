import { createServer } from 'node:http'
import { readFileSync, readdirSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { createChatRoute } from './chat.ts'
import { corpusReader } from './corpus.ts'

import { createAlerts } from './alerts.ts'

// Use the packaged corpus. Free App Service workers can sleep between requests. Serve only the compiled frontend, never the corpus or sources.
const read = corpusReader(resolve('server/chat/corpus.json'))
if (!read().docs.length) throw Error('Missing school notices')
const env = Object.fromEntries(Object.entries(process.env).filter(
  (pair): pair is [string, string] => pair[0].startsWith('MORU_') && !!pair[1]
))
const alerts = createAlerts({ ...env, CHAT_OFFLINE: '1' }, resolve('server/chat/corpus.json'), read)
const chat = createChatRoute(read, null, undefined, alerts?.remember, alerts?.feedback.offer)
const types: Record<string, string> = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
}
const files = new Map<string,Buffer>()
for (const name of ['index.html', 'moru.svg', 'pretendard-license.txt',
  ...readdirSync('dist/assets').map(file => 'assets/' + file)]) {
  if (types[extname(name)]) files.set('/' + name, readFileSync('dist/' + name))
}
const requests = new Map<string, number>()
setInterval(() => requests.clear(), 60_000).unref()
const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req,res) => {
  res.setHeader('X-Content-Type-Options','nosniff')
  const path = req.url?.split('?')[0] || '/'
  const api = path.match(/^\/api\/(chat|alerts|feedback)(\/.*)?$/)
  if (api) {
    const client = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress)
      .split(',').at(-1)!.trim().replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1')
    const count = requests.get(client) ?? 0
    if (count >= 30 || requests.size >= 5000) return res.writeHead(429, {'Retry-After':'60'}).end()
    requests.set(client,count+1)
    req.url = api[2] || '/'
    try {
      if (api[1] === 'chat') await chat(req, res)
      else if (!alerts) res.writeHead(503).end()
      else if (api[1] === 'alerts') await alerts.handle(req, res)
      else await alerts.feedback.handle(req, res)
    }
    catch { if (!res.headersSent) res.writeHead(503); res.end() }
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
  const key = path === '/' ? '/index.html' : path
  const body = files.get(key)
  if (!body) return res.writeHead(404).end()
  res.writeHead(200, {'Content-Type':types[extname(key)],
    'Cache-Control': key.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'})
  res.end(body)
}).listen(Number(process.env.PORT || 8080))
server.once('close', () => alerts?.close())
