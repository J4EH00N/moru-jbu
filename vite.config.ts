import { defineConfig, loadEnv, type PreviewServer, type ViteDevServer } from 'vite'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createChatRoute } from './server/chat.ts'

function attachChatApi(server: ViteDevServer | PreviewServer) {
  const env = loadEnv(server.config.mode, server.config.root, ['CHAT_'])
  const chat = createChatRoute(resolve(server.config.root, env.CHAT_CORPUS || 'server/chat/corpus.json'), env.CHAT_OFFLINE === '1' ? null : undefined)
  server.middlewares.use('/api/chat',(req,res)=>{
    chat(req,res).catch(()=>res.writeHead(500).end())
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
