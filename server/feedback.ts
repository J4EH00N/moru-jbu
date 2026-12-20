import { createHash, randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Pool } from 'pg'
import { feedbackNoteLimit, feedbackReasons, type FeedbackReason, type Vote } from '../src/chat/feedback/feedback.ts'
import type { ChatReply } from '../src/chat/types.ts'

export function questionTopic(reply: ChatReply) {
  if (reply.crisis) return '기타'
  if (reply.topic.state === 'decided') return reply.topic.label
  if (reply.majors.length) return '학과 문의'
  return reply.topic.state === 'ambiguous' ? '여러 주제' : '기타'
}

const fingerprint = (id: string, question: string) =>
  createHash('sha256').update(id).update(question).digest('hex')

type Answer = {
  topic: string
  title: string | null
  url: string | null
  generated: boolean
}

export async function saveFeedback(db: Pool, id: string, answer: Answer, vote: Vote | null) {
  if (!vote) {
    await db.query('delete from moru.answer_feedback where answer_id=$1', [id])
    return
  }
  // A changed evaluation goes back to the queue. Identical retries keep the review decision.
  await db.query(
    `insert into moru.answer_feedback as f (answer_id,topic,source_title,source_url,generated,rating,reason,note,shared_question)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict (answer_id) do update set
       rating=excluded.rating, reason=excluded.reason, note=excluded.note, shared_question=excluded.shared_question,
       status='new', decision='', reviewed_at=null, updated_at=now()
     where (f.rating, f.reason, f.note, f.shared_question)
       is distinct from (excluded.rating, excluded.reason, excluded.note, excluded.shared_question)`,
    [id, answer.topic, answer.title, answer.url, answer.generated, vote.rating,
      vote.rating === 'down' ? vote.reason : null, vote.rating === 'down' ? vote.note : '',
      vote.rating === 'down' ? vote.sharedQuestion ?? null : null])
}

function parseVote(data: Record<string, unknown>): Vote | null | undefined {
  const {rating, reason, note = ''} = data
  if (rating === null) return null
  if (rating === 'up') return {rating}
  if (rating !== 'down' || typeof reason !== 'string' || !Object.hasOwn(feedbackReasons, reason)
    || typeof note !== 'string' || note.length > feedbackNoteLimit || note.includes('\0')) return
  return {rating, reason:reason as FeedbackReason, note:note.trim()}
}

type Save = (id: string, answer: Answer, vote: Vote | null) => Promise<void>

export function createFeedback(save: Save) {
  // Validate a later opt-in without keeping the original question or the student's identity.
  const offered = new Map<string, {answer: Answer; fingerprint: string; expires: number}>()
  const lifetime = 24 * 60 * 60 * 1000
  function offer(reply: ChatReply, question: string) {
    if (reply.crisis) return
    const now = Date.now()
    for (const [key, value] of offered) {
      if (offered.size < 10000 && value.expires > now) break
      offered.delete(key)
    }
    const id = randomUUID()
    const source = reply.sources[0]
    offered.set(id, {
      answer: {topic:questionTopic(reply), title:source?.title ?? null, url:source?.url ?? null, generated:!!reply.generated},
      fingerprint: fingerprint(id,question), expires: now + lifetime,
    })
    return id
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    const end = (status: number) => res.writeHead(status, {'Cache-Control':'no-store'}).end()
    if (req.url !== '/' || req.method !== 'POST') return end(404)
    if (req.headers['content-type'] !== 'application/json' ||
        !['http://' + req.headers.host, 'https://' + req.headers.host].includes(req.headers.origin ?? '')) return end(403)
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 32 * 1024) return end(413)
    }
    let data
    try { data = JSON.parse(body) } catch { return end(400) }
    if (typeof data?.id !== 'string') return end(400)
    const vote = parseVote(data)
    if (vote === undefined) return end(400)
    const entry = offered.get(data.id)
    if (!entry || entry.expires <= Date.now()) return end(410)
    if (vote?.rating === 'down' && data.shareQuestion === true) {
      if (typeof data.question !== 'string' || data.question.includes('\0') ||
          fingerprint(data.id,data.question) !== entry.fingerprint) return end(400)
      vote.sharedQuestion = data.question
    }
    await save(data.id, entry.answer, vote)
    return end(204)
  }
  return {offer, handle}
}
