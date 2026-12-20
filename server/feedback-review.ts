import type { Pool } from 'pg'
import type { FeedbackReason } from '../src/chat/feedback/feedback.ts'

export const states = {new:'접수', reviewing:'검토 중', fixed:'반영 완료', dismissed:'보류'} as const
type Review = {
  id: number; shared_question: string | null; status: keyof typeof states; reason: FeedbackReason; note: string
  topic: string; generated: boolean; source_title: string | null; source_url: string | null
  updated_at: Date; decision: string; repeated: number
}

export async function feedbackReport(db: Pool, history: boolean) {
  const summary = await db.query<{up:number;down:number;pending:number}>(`
    select count(*) filter (where rating='up')::int as up,
           count(*) filter (where rating='down')::int as down,
           count(*) filter (where rating='down' and status in ('new','reviewing'))::int as pending
      from moru.answer_feedback`)
  const cases = await db.query<Review>(`
    select id, status, reason, note, topic,
           case when created_at > now()-interval '30 days' then shared_question end as shared_question,
           generated, source_title, source_url, updated_at, decision,
           count(*) over (partition by topic,source_url,reason)::int as repeated
      from moru.answer_feedback
     where rating='down' and (status in ('fixed','dismissed'))=$1
     order by reason in ('schedule','contact') desc, repeated desc, topic, source_url, reason, updated_at desc`, [history])
  return { summary:summary.rows[0], cases:cases.rows }
}

export async function reviewFeedback(db: Pool, id: number, status: 'reviewing' | 'fixed' | 'dismissed', decision: string) {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) throw Error('접수 번호를 확인하세요.')
  if (status !== 'reviewing' && (!decision.trim() || decision.length > 500)) {
    throw Error('확인한 근거와 처리 내용을 500자 이내로 남겨 주세요.')
  }
  const result = await db.query(`
    update moru.answer_feedback set status=$2,decision=$3,reviewed_at=now()
     where id=$1 and rating='down'
       and (case when $2='reviewing' then status in ('new','dismissed') else status='reviewing' end)`,
    [id, status, status === 'reviewing' ? '' : decision.trim()])
  if (!result.rowCount) throw Error('목록을 새로 확인하세요. 검토 중인 의견만 반영 또는 보류할 수 있어요.')
}
