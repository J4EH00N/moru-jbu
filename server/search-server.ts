import { createServer } from 'node:http'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import { createChatRoute } from './chat.ts'
import { corpusReader } from './corpus.ts'
import { createAlerts } from './alerts.ts'

// Azure preserves /home/data across ZIP deployments. Never serve this directory.
const packaged = resolve('server/chat/corpus.json')
const dataDir = process.env.WEBSITE_SITE_NAME ? '/home/data/moru' : process.env.MORU_DATA_DIR
if (dataDir) mkdirSync(dataDir, {recursive:true})
const file = dataDir ? resolve(dataDir, 'corpus.json') : packaged
const read = corpusReader(file, dataDir ? corpusReader(packaged)() : undefined)
if (!read().docs.length) throw Error('Missing school notices')
const env = Object.fromEntries(Object.entries(process.env).filter(
  (pair): pair is [string, string] => pair[0].startsWith('MORU_') && !!pair[1]
))
const alerts = createAlerts({ ...env, CHAT_OFFLINE: '1' }, file, read)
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
  const api = path.match(/^\/api\/(chat|alerts|feedback|refresh)(\/.*)?$/)
  if (api) {
    const client = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress)
      .split(',').at(-1)!.trim().replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1')
    const count = requests.get(client) ?? 0
    if (count >= 30 || requests.size >= 5000) return res.writeHead(429, {'Retry-After':'60'}).end()
    requests.set(client,count+1)
    req.url = api[2] || '/'
    try {
      if (api[1] === 'refresh') {
        const ticket = req.headers['x-moru-ticket']
        if (!alerts || !dataDir || api[2] || req.method !== 'POST' ||
          typeof ticket !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(ticket)) {
          return res.writeHead(403).end()
        }
        const report = await alerts.scheduledRefresh(ticket)
        if (report === null) return res.writeHead(403).end()
        res.writeHead(report?.complete ? 200 : 503, {'Content-Type':'application/json','Cache-Control':'no-store'})
        return res.end(JSON.stringify(report ?? {complete:false}))
      }
      if (api[1] === 'chat') {
        await chat(req, res)
        if (res.statusCode === 200 && res.writableEnded) alerts?.countQuestion()
      }
      else if (!alerts) res.writeHead(503).end()
      else if (api[1] === 'alerts') await alerts.handle(req, res)
      else await alerts.feedback.handle(req, res)
    }
    catch { if (!res.headersSent) res.writeHead(503); res.end() }
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
  const key = ['/', '/admin', '/admin/'].includes(path) ? '/index.html' : path
  const body = files.get(key)
  if (!body) return res.writeHead(404).end()
  res.writeHead(200, {'Content-Type':types[extname(key)],
    'Cache-Control': key.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'})
  res.end(body)
}).listen(Number(process.env.PORT || 8080))
server.once('close', () => alerts?.close())
