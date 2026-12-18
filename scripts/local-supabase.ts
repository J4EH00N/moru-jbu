import { execSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

// Keep local Docker ports on loopback and never copy the admin key into application config.
function run(command: string) {
  try { return execSync(command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }) }
  catch { throw new Error('실행 실패: ' + command) }
}

if (!run('docker network ls --format "{{.Name}}"').split(/\r?\n/).includes('moru-local')) {
  run('docker network create --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 moru-local')
}
run('supabase start --network-id moru-local -x realtime,storage-api,imgproxy,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor')
run('supabase migration up')
const { API_URL, PUBLISHABLE_KEY, DB_URL } = parseEnv(run('supabase status -o env'))
if (!API_URL || !PUBLISHABLE_KEY || !DB_URL) throw Error('로컬 Supabase 상태를 확인하세요.')
const file = '.env.local'
const current = existsSync(file) ? readFileSync(file, 'utf8') : ''
if (!/^MORU_(SUPABASE_URL|PUBLISHABLE_KEY|DATABASE_URL)=/m.test(current)) {
  writeFileSync(file, `\nMORU_SUPABASE_URL=${API_URL}\nMORU_PUBLISHABLE_KEY=${PUBLISHABLE_KEY}\nMORU_DATABASE_URL=${DB_URL}\n`, { flag: 'a', mode: 0o600 })
} else console.log('기존 .env.local 연결 설정을 유지합니다.')
console.log('모루 로컬 DB 준비 완료. 앱 서버를 다시 시작하세요.')
