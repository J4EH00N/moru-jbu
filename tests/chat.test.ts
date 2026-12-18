import test from 'node:test'
import assert from 'node:assert/strict'
import contactList from '../src/chat/data/contacts.json' with { type: 'json' }
import topicData from '../src/chat/data/topics.json' with { type: 'json' }
import questions from './fixtures/chat-questions.json' with { type: 'json' }
import { majorKeys, matchQuestion, normalize, suggestions, withSemantic, type TopicMatch } from '../src/chat/match.ts'
import { buildIndex, hybrid } from '../src/chat/search.ts'
import type { Contact, TopicData } from '../src/chat/types.ts'
import { createChat, createChatRoute } from '../server/chat.ts'
import { Readable } from 'node:stream'

const contacts = contactList as Contact[]
const data = topicData as TopicData
const topicOf = (q: string) => {
  const t = matchQuestion(q, data, contacts).topic
  return t.state === 'decided' ? t.topic.id : t.state
}

test('질문 예시의 직접 표현은 모두 기대한 주제로 간다', () => {
  const misses = questions.filter(q => q.kind === 'direct' && topicOf(q.question) !== q.topic)
  assert.deepEqual(misses, [])
})

test('돌려 말한 질문은 결과만 기록한다', t => {
  const all = questions.filter(q => q.kind === 'paraphrase')
  const hits = all.filter(q => topicOf(q.question) === q.topic)
  t.diagnostic(`paraphrase ${hits.length}/${all.length}`)
})

test('띄어쓰기, 문장부호, 영문 대소문자 차이를 무시한다', () => {
  assert.equal(normalize('Wi-Fi 비밀 번호?'), 'wifi비밀번호')
  assert.equal(topicOf('기 숙 사 전화'), 'dorm')
})

test('긴 키워드가 짧은 키워드를 이기고, 같으면 애매함이다', () => {
  assert.equal(topicOf('학자금대출 문의'), 'tuition')
  const t = matchQuestion('대출 문의', data, contacts).topic
  assert.equal(t.state, 'ambiguous')
  assert.deepEqual(t.state === 'ambiguous' ? t.topics.map(x => x.id).sort() : [], ['library', 'tuition'])
})

test('아무 키워드도 없으면 없음이다', () => {
  assert.equal(topicOf('오늘 점심 뭐 먹지'), 'none')
})

test('위기 표현은 다른 주제와 함께 있어도 잡는다', () => {
  const m = matchQuestion('휴학하고 싶고 죽고 싶어요', data, contacts)
  assert.equal(m.crisis, true)
  assert.equal(m.topic.state === 'decided' && m.topic.topic.id, 'leave')
  assert.equal(matchQuestion('휴학 신청', data, contacts).crisis, false)
})

test('전공 이름으로 사무실을 찾고, 번호가 다르면 두 표를 다 준다', () => {
  assert.deepEqual(majorKeys('건축학전공'), ['건축학', '건축'])
  assert.deepEqual(majorKeys('유아교육과'), ['유아교육'])
  assert.deepEqual(matchQuestion('경영학과 사무실 번호', data, contacts).majors.map(c => c.phone).sort(), ['031-8075-1246', '031-8075-1505'])
  const special = matchQuestion('유아특수교육과 사무실', data, contacts).majors
  assert.ok(special.length > 0 && special.every(c => c.majors?.includes('유아특수교육과')))
  assert.equal(matchQuestion('정보보호학전공 사무실', data, contacts).majors.length, 1)
})

test('추천 칩은 확인된 주제만, 정해진 순서로, 최대 8개다', () => {
  const chips = suggestions(data.topics)
  assert.ok(chips.length > 0 && chips.length <= 8 && chips.every(t => t.verified))
  const order = ['leave', 'scholarship', 'dorm', 'shuttle', 'courses', 'certificate', 'counseling', 'account']
  const fixed = chips.map(t => t.id).filter(id => order.includes(id))
  assert.deepEqual(fixed, order.filter(id => fixed.includes(id)))
})

test('칩 이름을 그대로 보내도 그 주제로 간다', () => {
  for (const t of data.topics) assert.equal(topicOf(t.label), t.id, t.label)
})

test('서버 답: 위기 카드, 확인된 주제 연락처, 확인 안 된 주제는 대표전화, 자료는 3개 이하', async () => {
  const chat = createChat({ builtAt: '2026-12-18', docs: [
    { url: 'u1', title: '휴학 신청 안내', date: '2026-12-01', fetchedAt: '2026-12-18', text: '휴학 신청은 포털에서 한다' },
    { url: 'u2', title: '기숙사 입사 안내', date: '2026-12-02', fetchedAt: '2026-12-18', text: '생활관 입사 신청' },
  ] })
  const dorm = await chat('기숙사 문의')
  assert.equal(dorm.topic.state === 'decided' && dorm.topic.contacts[0].phone, '031-8075-1273~4')
  assert.equal(dorm.sources[0].url, 'u2')
  assert.equal((await chat('죽고 싶어')).crisis?.map(c => c.phone).join(), '031-8075-1139~40,109')
  const leave = await chat('휴학 신청 어디서 해요? 경영학전공')
  assert.equal(leave.fallback.phone, '031-8075-1000')
  assert.equal(leave.majors.length, 2)
  assert.ok(leave.sources.length <= 3)
  if (leave.topic.state === 'decided' && !leave.topic.verified) assert.deepEqual(leave.topic.contacts, [])
  assert.equal((await chat('가'.repeat(5000))).answer, null)
})

test('자료 묶음 파일이 없고 모델을 못 불러와도 연락처는 답한다', async () => {
  const route = createChatRoute('no/such/corpus.json', async () => { throw new Error('offline') })
  const req = Object.assign(Readable.from([JSON.stringify({ question: '기숙사' })]),
    { method: 'POST', url: '/', headers: { host: 'x', origin: 'http://x', 'content-type': 'application/json' } })
  let status = 0, body = ''
  const res = { writeHead: (s: number) => { status = s; return res }, end: (b: string) => { body = b } }
  await route(req as never, res as never)
  assert.equal(status, 200)
  assert.equal(JSON.parse(body).topic.contacts[0].phone, '031-8075-1273~4')
})

test('의미 점수: 키워드가 없으면 뚜렷한 1등만 정하고, 비슷하면 되묻고, 낮으면 모른다', () => {
  const [a, b, c] = data.topics
  const none: TopicMatch = { state: 'none' }
  const s = (x: number, y: number, z: number) => [{ topic: a, score: x }, { topic: b, score: y }, { topic: c, score: z }]
  assert.deepEqual(withSemantic(none, s(0.86, 0.84, 0.8)), { state: 'decided', topic: a })
  assert.deepEqual(withSemantic(none, s(0.86, 0.855, 0.8)), { state: 'ambiguous', topics: [a, b] })
  assert.deepEqual(withSemantic(none, s(0.82, 0.81, 0.8)), none)
})

test('의미 점수: 키워드와 뚜렷하게 다르면 둘 다 보여 주고, 같거나 키워드가 애매하면 키워드를 따른다', () => {
  const [a, b] = data.topics
  const decided: TopicMatch = { state: 'decided', topic: a }
  assert.deepEqual(withSemantic(decided, [{ topic: b, score: 0.87 }, { topic: a, score: 0.85 }]), { state: 'ambiguous', topics: [a, b] })
  assert.deepEqual(withSemantic(decided, [{ topic: a, score: 0.87 }, { topic: b, score: 0.85 }]), decided)
  const ambiguous: TopicMatch = { state: 'ambiguous', topics: [a, b] }
  assert.deepEqual(withSemantic(ambiguous, [{ topic: b, score: 0.9 }]), ambiguous)
})

test('하이브리드 검색: 의미 점수가 문턱 아래인 자료는 글자가 맞아도 숨긴다', () => {
  const index = buildIndex([
    { url: 'u1', title: '휴학 신청 안내', date: '', fetchedAt: '', text: '휴학 신청은 포털에서 한다' },
    { url: 'u2', title: '점심 메뉴', date: '', fetchedAt: '', text: '오늘 점심은 학생식당' },
  ])
  const v = (x: number) => new Float32Array([x, Math.sqrt(1 - x * x)])
  const q = new Float32Array([1, 0])
  assert.deepEqual(hybrid(index, [v(0.9), v(0.5)], '휴학 점심', q).map(s => s.url), ['u1'])
  assert.deepEqual(hybrid(index, [v(0.8), v(0.5)], '휴학 점심', q), [])
})
