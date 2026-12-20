import { isSchoolSession } from '../src/chat/account/schoolAccount.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createClient } from '@supabase/supabase-js'
import { BadInput, createAlertStore } from './alert-store.ts'
import { refreshNotices } from './refresh-notices.ts'
import type { Corpus } from '../src/chat/types.ts'

export function createAlerts(env: Record<string,string>, file: string, read: () => Corpus) {
  const { MORU_SUPABASE_URL: url, MORU_PUBLISHABLE_KEY: key, MORU_DATABASE_URL: connection } = env
  if (!url || !key || !connection) return
  if (!key.startsWith('sb_publishable_')) throw Error('MORU_PUBLISHABLE_KEY에는 Supabase 공개 키만 사용할 수 있습니다.')
  const auth = createClient(url, key, {auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }).auth
  // Cache public provider flags, never provider credentials.
  let providers: Promise<{google:boolean}> | undefined
  let expires = 0
  function socialProviders() {
    if (!providers || Date.now() >= expires) {
      expires = Date.now() + 60000
      providers = fetch(new URL('/auth/v1/settings', url), {
        headers: {apikey: key!}, signal: AbortSignal.timeout(2000),
      }).then(async response => {
        if (!response.ok) throw Error('Auth settings unavailable')
        const {external} = await response.json()
        return {google: external?.google === true}
      }).catch(() => {
        expires = Date.now() + 5000
        return {google:false}
      })
    }
    return providers
  }
  const store = createAlertStore(connection)
  let synced: Corpus | undefined
  let syncing: Promise<void> | undefined
  const sync = () => {
    const corpus = read()
    if (synced === corpus) return
    syncing ??= store.sync(corpus.docs).then(() => { synced = corpus }).finally(() => { syncing = undefined })
    return syncing
  }
  let collecting = false
  async function refresh(scheduled = false) {
    if (collecting) return
    collecting = true
    try {
      await sync()
      const tracked = await store.tracked()
      const report = scheduled || tracked.size || await store.hasPreferences()
        ? await refreshNotices(file, read, tracked, undefined, scheduled ? Date.now() + 110000 : Infinity)
        : undefined
      await sync()
      await store.remind()
      return report
    } catch { console.warn('모루 공지 갱신 실패. 다음 주기에 다시 시도합니다.') }
    finally { collecting = false }
  }
  const interval = Number(env.MORU_REFRESH_MINUTES ?? 30)
  const timer = env.CHAT_OFFLINE !== '1' && interval >= 10
    ? setInterval(refresh, interval * 60000).unref() : undefined
  sync()?.catch(() => console.warn('모루 DB 연결 또는 마이그레이션을 확인하세요.'))

  async function currentUser(req: IncomingMessage) {
    const token = req.headers.authorization?.match(/^Bearer ([^\s]+)$/)?.[1]
    if (!token) return null
    const { data: { user }, error } = await auth.getUser(token)
    return !error && user && isSchoolSession(user, token) ? user : null
  }

  async function remember(req: IncomingMessage, question: string, answer: string) {
    const user = await currentUser(req)
    return user ? store.remember(user.id, question, answer) : false
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const reply = (data: unknown, status = 200) => {
      res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' })
      res.end(JSON.stringify(data))
    }
    if (req.method === 'GET' && req.url === '/config') return reply({ url, key, ...await socialProviders() })
    const history = req.method === 'GET' && req.url === '/history'
    const deleting = req.method === 'DELETE' && req.url === '/account'
    if (!deleting && !history && (req.url !== '/' || !['GET','POST'].includes(req.method ?? ''))) return reply({}, 404)
    const user = await currentUser(req)
    if (!user) return reply({}, 401)
    if (deleting) {
      if (req.headers['x-moru-confirm'] !== 'delete-account' ||
          !['http://' + req.headers.host,'https://' + req.headers.host].includes(req.headers.origin ?? '')) return reply({}, 403)
      // currentUser verified this token with Supabase. Never accept an ID from the request body.
      const {session_id} = JSON.parse(Buffer.from(req.headers.authorization!.split('.')[1], 'base64url').toString())
      if (!session_id || !await store.deleteAccount(user.id, session_id)) return reply({}, 409)
      return reply({deleted:true})
    }
    if (history) return reply(await store.history(user.id))
    await sync()
    if (req.method === 'POST') {
      if (req.headers['content-type'] !== 'application/json' ||
          !['http://' + req.headers.host,'https://' + req.headers.host].includes(req.headers.origin ?? '')) return reply({}, 403)
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        body += chunk
        if (body.length > 4096) return reply({}, 413)
      }
      try {
        const data = JSON.parse(body)
        if (!data || typeof data !== 'object') throw new BadInput()
        await store.change(user.id, data)
      } catch (e) {
        if (e instanceof SyntaxError || e instanceof BadInput) return reply({ error: '항목을 다시 확인해 주세요.' }, 400)
        throw e
      }
    }
    reply(await store.dashboard(user.id, user.email ?? '모루 회원'))
  }
  async function scheduledRefresh(ticket: string) {
    if (!await store.claimRefresh(ticket)) return null
    return refresh(true)
  }
  return { scheduledRefresh, handle, remember, feedback: store.feedback, close() { clearInterval(timer); void store.close() } }
}
