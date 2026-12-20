import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Pool } from 'pg'
import { feedbackNoteLimit, feedbackReasons, type FeedbackReason, type Vote } from '../src/chat/feedback/feedback.ts'
import type { ChatReply } from '../src/chat/types.ts'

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
    `insert into moru.answer_feedback as f (answer_id,topic,source_title,source_url,generated,rating,reason,note)
     values ($1,$2,$3,$4,$5,$6,$7,$8)
     on conflict (answer_id) do update set
       rating=excluded.rating, reason=excluded.reason, note=excluded.note,
       status='new', decision='', reviewed_at=null, updated_at=now()
     where (f.rating, f.reason, f.note) is distinct from (excluded.rating, excluded.reason, excluded.note)`,
    [id, answer.topic, answer.title, answer.url, answer.generated, vote.rating,
      vote.rating === 'down' ? vote.reason : null, vote.rating === 'down' ? vote.note : ''])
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
  // Keep only public context for eligible answers, never the question, answer text or identity.
  const offered = new Map<string, Answer & {expires: number}>()
  const lifetime = 24 * 60 * 60 * 1000
  function offer(reply: ChatReply) {
    if (reply.crisis) return
    const now = Date.now()
    for (const [key, value] of offered) {
      if (offered.size < 10000 && value.expires > now) break
      offered.delete(key)
    }
    const id = randomUUID()
    const source = reply.sources[0]
    offered.set(id, {
      topic: reply.topic.state === 'decided' ? reply.topic.label : reply.topic.state === 'ambiguous' ? '주제 선택' : '기타',
      title: source?.title ?? null, url: source?.url ?? null, generated: !!reply.generated, expires: now + lifetime,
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
      if (body.length > 2048) return end(413)
    }
    let data
    try { data = JSON.parse(body) } catch { return end(400) }
    if (typeof data?.id !== 'string') return end(400)
    const vote = parseVote(data)
    if (vote === undefined) return end(400)
    const answer = offered.get(data.id)
    if (!answer || answer.expires <= Date.now()) return end(410)
    await save(data.id, answer, vote)
    return end(204)
  }
  return {offer, handle}
}
