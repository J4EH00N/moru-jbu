import { Pool } from 'pg'
import { loadEnv } from 'vite'
import { feedbackReport, reviewFeedback, states } from '../server/feedback-review.ts'
import { feedbackReasons } from '../src/chat/feedback/feedback.ts'

const args = process.argv.slice(2)
const cloud = args[0] === '--cloud'
if (cloud) args.shift()
const [command='list', id, ...note] = args
const label = cloud ? '클라우드' : '로컬'
const script = cloud ? 'feedback:cloud' : 'feedback'
const time = new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul', dateStyle:'short', timeStyle:'short'})
const clean = (text: string) => text.replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').trim()

async function run() {
  const {MORU_DATABASE_URL: connectionString} = loadEnv(cloud ? 'production' : 'development', process.cwd(), 'MORU_')
  if (!connectionString || cloud === ['localhost','127.0.0.1','[::1]'].includes(new URL(connectionString).hostname)) {
    throw Error(label + ' DB 설정을 확인하세요.')
  }
  const db = new Pool({connectionString, max:1, connectionTimeoutMillis:5000})
  try {
    if (command === 'review' || command === 'fix' || command === 'dismiss') {
      const status = command === 'review' ? 'reviewing' : command === 'fix' ? 'fixed' : 'dismissed'
      await reviewFeedback(db, Number(id), status, note.join(' '))
      console.log(label + ' #' + id + ' · ' + states[status])
      return
    }
    if (command !== 'list' && command !== 'history') {
      throw Error('사용법  npm run ' + script + ' -- list | history | review 번호 | fix 번호 "수정 근거" | dismiss 번호 "보류 사유"')
    }
    const {summary, cases} = await feedbackReport(db, command === 'history')
    console.log(label + ' · 도움 됨 ' + summary.up + '건 · 도움 안 됨 ' + summary.down + '건 · 미처리 ' + summary.pending + '건')
    for (const item of cases) {
      console.log('\n#' + item.id, states[item.status], time.format(item.updated_at), '·', clean(item.topic), '·', item.generated ? 'AI 요약' : '기본 안내')
      console.log(feedbackReasons[item.reason], '· 같은 유형 ' + item.repeated + '건')
      if (item.source_title) console.log(clean(item.source_title), clean(item.source_url ?? ''))
      if (item.note) console.log('학생 의견  ' + clean(item.note))
      if (item.decision) console.log('처리 근거  ' + clean(item.decision))
    }
  } finally { await db.end() }
}
run().catch(error => {
  console.error(error.code || error instanceof TypeError ? 'DB 연결과 피드백 테이블을 확인하세요.' : error.message)
  process.exitCode = 1
})
