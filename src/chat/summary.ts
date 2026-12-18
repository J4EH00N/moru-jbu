import type { ChatReply, Contact } from './types.ts'

// 답 복사용 글. 화면과 같은 순서로 위기 연락처, 관련 공지, 추가 문의처를 적는다.
const line = (c: Contact) => `${c.name}${c.detail ? ' ' + c.detail : ''} ${c.dial}`
export function summary(reply: ChatReply) {
  const topic = reply.topic.state === 'decided' && reply.topic.verified ? reply.topic.contacts : []
  const contacts = [...topic, ...reply.majors]
  return [
    ...(reply.crisis ?? []).map(line),
    ...(reply.answer ? [reply.answer] : []),
    ...(reply.inquiry ? [reply.inquiry] : []),
    ...reply.sources.map(s => `${s.title} ${s.url}`),
    ...(contacts.length ? contacts.map(line) : reply.crisis ? [] : [`대표전화 ${reply.fallback.dial}`]),
  ].join('\n')
}
