// 질문을 주제, 전공 사무실, 위기 표현으로 나눈다. 화면과 분리한 순수 함수다.
import type { Contact, Topic, TopicData } from '../types.ts'

export type TopicMatch =
  | { state: 'decided'; topic: Topic }
  | { state: 'ambiguous'; topics: Topic[] }
  | { state: 'none' }

export type Match = { crisis: boolean; topic: TopicMatch; majors: Contact[] }

// NFC, 소문자, 글자와 숫자만 남긴다. 그래서 띄어쓰기와 문장부호 차이를 무시한다.
export function normalize(text: string) {
  return text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

const found = (q: string, words: string[]) => words.map(normalize).filter(w => w && q.includes(w))

// 건축학전공은 건축학과 건축, 유아교육과는 유아교육이 된다.
export function majorKeys(name: string) {
  const base = normalize(name).replace(/(전공|과)$/, '')
  return [...new Set([base, base.replace(/학$/, '')])].filter(k => k.length >= 2)
}

export function matchQuestion(question: string, data: TopicData, contacts: Contact[]): Match {
  const q = normalize(question)
  // 맞은 키워드의 글자 수를 더한다. 그래서 학자금대출(5자)이 대출(2자)을 이긴다.
  const scored = data.topics
    .map(topic => ({ topic, score: found(q, topic.keywords).reduce((n, w) => n + w.length, 0) }))
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score)
  const best = scored.filter(s => s.score === scored[0]?.score).map(s => s.topic)
  const topic: TopicMatch = best.length === 0 ? { state: 'none' }
    : best.length === 1 ? { state: 'decided', topic: best[0] }
    : { state: 'ambiguous', topics: best.slice(0, 3) }
  const majors = contacts
    .filter(c => c.majors?.some(m => majorKeys(m).some(k => q.includes(k))))
    .filter((c, i, all) => all.findIndex(o => o.phone === c.phone) === i)
  return { crisis: found(q, data.crisis.keywords).length > 0, topic, majors }
}

// 의미 점수(질문과 주제 설명의 코사인)로 키워드 결과를 보완한다. 위기 표현과 전공은 키워드로만 찾는다.
// min 0.83: 학교와 무관한 질문 12개의 최고점이 0.821이었다. margin 0.01: 틀린 1등은 대부분 2등과 0.01 안쪽이었다.
// 두 값은 tests/fixtures/chat-questions.json의 돌려 말한 질문과 무관한 질문으로 정했다(2026-12-18).
export const SEMANTIC = { min: 0.83, margin: 0.01 }

export function withSemantic(keyword: TopicMatch, scores: { topic: Topic; score: number }[], { min, margin } = SEMANTIC): TopicMatch {
  const ranked = [...scores].sort((a, b) => b.score - a.score)
  const best = ranked[0]
  if (!best || best.score < min || keyword.state === 'ambiguous') return keyword
  const close = ranked.filter(s => best.score - s.score < margin).slice(0, 3).map(s => s.topic)
  if (keyword.state === 'none') return close.length === 1 ? { state: 'decided', topic: best.topic } : { state: 'ambiguous', topics: close }
  // 키워드와 의미가 뚜렷하게 다른 주제를 가리키면 둘 다 보여 주고 고르게 한다.
  const own = scores.find(s => s.topic.id === keyword.topic.id)?.score ?? 0
  return close.length === 1 && best.topic.id !== keyword.topic.id && best.score - own >= margin
    ? { state: 'ambiguous', topics: [keyword.topic, best.topic] }
    : keyword
}

const CHIP_ORDER = ['leave', 'scholarship', 'dorm', 'shuttle', 'courses', 'certificate', 'counseling', 'account']

// 정해진 순서에서 확인 안 된 주제를 빼고, 빈자리는 topics.json 순서(4.3 가 표가 먼저)로 채운다.
export function suggestions(topics: Topic[], max = 8) {
  return [...new Set([...CHIP_ORDER, ...topics.map(t => t.id)])]
    .map(id => topics.find(t => t.id === id))
    .filter((t): t is Topic => !!t?.verified)
    .slice(0, max)
}
