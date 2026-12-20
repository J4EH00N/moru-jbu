// 브라우저나 서버가 보낸 오류 원문은 화면에 표시하지 않는다.
export class AccountError extends Error {}

export function accountMessage(error: unknown, fallback: string) {
  if (error instanceof AccountError) return error.message
  if (error instanceof TypeError || error instanceof DOMException) {
    return '인터넷 연결을 확인한 뒤 다시 시도해 주세요.'
  }
  return fallback
}

async function connect() {
  const response = await fetch('/api/alerts/config', {signal: AbortSignal.timeout(10000)})
  if (!response.ok) throw Error('로그인 설정을 불러오지 못했어요.')
  const {url, key, google} = await response.json()
  const {createClient} = await import('@supabase/supabase-js')
  return {client: createClient(url, key, { auth: { flowType: 'pkce' } }), google}
}

export type Connection = Awaited<ReturnType<typeof connect>>
let connection: Promise<Connection> | undefined

export function getConnection() {
  return connection ??= connect().catch(error => {
    connection = undefined
    throw error
  })
}

export function resetConnection() {
  connection = undefined
}
