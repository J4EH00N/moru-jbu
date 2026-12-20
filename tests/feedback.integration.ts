import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { saveFeedback } from '../server/feedback.ts'
import { feedbackReport, reviewFeedback } from '../server/feedback-review.ts'

test('로컬 DB에서 평가 변경, 반복 건수, 검토와 처리, 취소를 확인한다', async () => {
  const connectionString = process.env.MORU_DATABASE_URL
  if (!connectionString || new URL(connectionString).host !== '127.0.0.1:54322') throw Error('로컬 Supabase 전용입니다.')
  const db = new Pool({connectionString,max:1})
  const id = randomUUID()
  const answer = {topic:'기숙사',title:'신청 공지',url:'https://www.joongbu.ac.kr/test/' + id,generated:false}
  const down = {rating:'down', reason:'schedule', note:'기한 재확인'} as const
  try {
    await db.query('begin')
    const permissions = await db.query(`select
      has_table_privilege('moru_app','moru.answer_feedback','SELECT') as can_review,
      has_table_privilege('moru_app','moru.answer_feedback','INSERT') as can_vote,
      has_table_privilege('moru_app','moru.answer_feedback','UPDATE') as can_change,
      has_table_privilege('moru_app','moru.answer_feedback','DELETE') as can_cancel,
      has_sequence_privilege('moru_app','moru.answer_feedback_id_seq','USAGE') as can_issue,
      has_table_privilege('anon','moru.answer_feedback','SELECT,INSERT,UPDATE,DELETE') as public_access,
      has_table_privilege('authenticated','moru.answer_feedback','SELECT,INSERT,UPDATE,DELETE') as direct_access`)
    assert.deepEqual(permissions.rows[0], {
      can_review:true, can_vote:true, can_change:true, can_cancel:true, can_issue:true,
      public_access:false, direct_access:false,
    })
    const initial = await feedbackReport(db, false)
    const sharedId = randomUUID()
    const sharedQuestion = '언제 신청하나요?'
    const getShared = async () => (await feedbackReport(db,false)).cases.find(row=>row.source_url===answer.url)?.shared_question
    await saveFeedback(db,sharedId,answer,{...down,sharedQuestion})
    assert.equal(await getShared(),sharedQuestion)
    await saveFeedback(db,sharedId,answer,down)
    assert.equal(await getShared(),null)
    await saveFeedback(db,sharedId,answer,{...down,sharedQuestion})
    await db.query("update moru.answer_feedback set created_at=now()-interval '31 days' where answer_id=$1",[sharedId])
    assert.equal(await getShared(),null)
    await saveFeedback(db,sharedId,answer,null)
    assert.equal(await getShared(),undefined)
    await saveFeedback(db,id,answer,{rating:'up'})
    assert.equal((await feedbackReport(db,false)).summary.up, initial.summary.up + 1)
    await saveFeedback(db,id,answer,down)
    await saveFeedback(db,id,answer,down)
    await saveFeedback(db,randomUUID(),answer,down)
    const queue = await feedbackReport(db, false)
    const item = queue.cases.find(row => row.source_url === answer.url)!
    assert.equal(item.repeated,2)
    assert.equal(queue.summary.up,initial.summary.up)
    assert.equal(queue.summary.down,initial.summary.down+2)
    await assert.rejects(reviewFeedback(db,item.id,'fixed','미검토'))
    await reviewFeedback(db,item.id,'reviewing','')
    await assert.rejects(reviewFeedback(db,item.id,'fixed',' '))
    await reviewFeedback(db,item.id,'fixed','원문 확인 후 같은 질문 재검증')
    const reviewed = await db.query('select answer_id from moru.answer_feedback where id=$1',[item.id])
    const reviewedId = reviewed.rows[0].answer_id
    await saveFeedback(db,reviewedId,answer,down)
    const closed = (await feedbackReport(db,true)).cases.find(row=>row.id === item.id)
    assert.equal(closed?.status,'fixed')
    assert.match(closed!.decision,/재검증/)
    await saveFeedback(db,reviewedId,answer,{...down,reason:'source'})
    assert.equal((await feedbackReport(db,false)).cases.find(row=>row.id===item.id)?.status,'new')
    await reviewFeedback(db,item.id,'reviewing','')
    await reviewFeedback(db,item.id,'dismissed','근거 자료 부족')
    await saveFeedback(db,reviewedId,answer,null)
    assert.ok(!(await feedbackReport(db,true)).cases.some(row => row.id===item.id))
    assert.equal((await feedbackReport(db,false)).summary.down,initial.summary.down+1)
  } finally {
    await db.query('rollback')
    await db.end()
  }
})
