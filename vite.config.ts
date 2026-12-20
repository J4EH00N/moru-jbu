import { defineConfig, loadEnv, type PreviewServer, type ViteDevServer } from 'vite'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createLocalModel } from './server/local-model.ts'
import { createChatRoute } from './server/chat.ts'
import { corpusReader } from './server/corpus.ts'
import { createAlerts } from './server/alerts.ts'

function attachChatApi(server: ViteDevServer | PreviewServer) {
  const env = loadEnv(server.config.mode, server.config.root, ['CHAT_', 'MORU_'])
  const offline = env.CHAT_OFFLINE === '1'
  const model = offline || env.CHAT_LLM === '0'
    ? undefined : createLocalModel(undefined, undefined, Number(env.CHAT_OLLAMA_PORT || 11434))
  const file = resolve(server.config.root, env.CHAT_CORPUS || 'server/chat/corpus.json')
  const read = corpusReader(file)
  const alerts = createAlerts(env, file, read)
  const chat = createChatRoute(read, offline ? null : undefined, model, alerts?.remember, alerts?.feedback.offer)
  server.httpServer?.once('close', () => alerts?.close())
  server.middlewares.use('/api/feedback', (req, res) => {
    if (!alerts) return res.writeHead(503).end()
    alerts.feedback.handle(req, res).catch(() => res.writeHead(503).end())
  })
  server.middlewares.use('/api/alerts', (req, res) => {
    if (!alerts) return res.writeHead(503).end()
    alerts.handle(req, res).catch(() => res.writeHead(503).end())
  })
  server.middlewares.use('/api/chat',(req,res)=>{
    chat(req,res).then(()=>{
      if (res.statusCode === 200 && res.writableEnded) alerts?.countQuestion()
    }).catch(()=>res.writeHead(500).end())
  })
}

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'chat-api',
    configureServer: attachChatApi,
    configurePreviewServer: attachChatApi,
  }],
  resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
})
