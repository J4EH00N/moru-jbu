// POST /api/chat. 질문을 받아 연락처 카드와 학교 자료를 돌려준다. 질문 원문은 저장하거나 로그에 남기지 않는다.
import { existsSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import contactList from '../src/chat/data/contacts.json' with { type: 'json' }
import topicData from '../src/chat/data/topics.json' with { type: 'json' }
import { matchQuestion, withSemantic } from '../src/chat/match.ts'
import { buildIndex, dot, hybrid, search, titleSearch } from '../src/chat/search.ts'
import type { ChatReply, Contact, Corpus, Source, Topic, TopicData, TopicReply } from '../src/chat/types.ts'
import { embed as modelEmbed, type Embed } from './embed.ts'

import { noticeAnswer } from './notice-answer.ts'
import { createGuidance, guides } from './guides.ts'

const contacts = contactList as Contact[]
const data = topicData as TopicData
const pick = (ids: string[]) => ids.flatMap(id => contacts.filter(c => c.id === id))
const topicText = (t: Topic) => `${t.label}. ${t.description}. ${t.keywords.join(', ')}`
const decode = (s: string) => {
  const b = Buffer.from(s, 'base64')
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
}

// embed가 없으면(단위 테스트) 키워드와 글자 조각 검색만 쓴다.
export function createChat(corpus: Corpus, embed?: Embed) {
  const documents = new Map(corpus.docs.map(doc => [doc.url, doc]))
  const index = buildIndex(corpus.docs)
  const guide = createGuidance(index, data.topics)
  const boards = [...new Set(corpus.docs.map(d => d.board).filter((b): b is string => !!b?.endsWith('공지')))]
  const vectors = corpus.docs.flatMap(d => (d.vectors ?? []).map(decode))
  // 벡터가 조각과 하나씩 맞을 때만 하이브리드 검색을 쓴다. 벡터 없는 옛 자료 묶음은 글자 조각 검색으로 간다.
  const aligned = vectors.length > 0 && vectors.length === index.entries.length
  let topicVectors: Promise<Float32Array[]> | undefined
  const [fallback] = pick(['main-line'])
  return async (input: string): Promise<ChatReply> => {
    const question = input.trim().slice(0, 300)
    const m = matchQuestion(question, data, contacts)
    let t = m.topic
    const boardQuery = question.replace(/\s/g, '').replace(/공지(사항)?$/, '')
    const board = boards.find(b => b === boardQuery + '공지' || (b === '비교과공지' && boardQuery === '비교과프로그램'))
    let guidance = m.crisis || board ? undefined : guide(question, t.state === 'decided' ? t.topic : undefined)
    let sources: Source[] | undefined = board ? titleSearch(index, question, (_, doc) => doc.board === board) : guidance?.sources
    if (board) t = { state: 'none' }
    if (guidance?.sources) t = { state: 'decided', topic: guidance.topic }
    if (embed && !sources && !m.crisis) {
      try {
        topicVectors ??= embed(data.topics.map(topicText), 'passage').catch(error => { topicVectors = undefined; throw error })
        const [[q], tv] = await Promise.all([embed([question], 'query'), topicVectors])
        t = withSemantic(t, data.topics.map((topic, i) => ({ topic, score: dot(q, tv[i]) })))
        if (aligned) sources = hybrid(index, vectors, question, q)
      } catch (error) {
        // 모델을 못 불러오면 키워드 답으로 계속한다. 질문 원문은 남기지 않는다.
        console.warn('의미 매칭을 건너뜀:', (error as Error).message)
      }
    }
    if (m.crisis || t.state === 'ambiguous') sources = []
    if (!sources) sources = search(index, question)
    if (!m.crisis && !board && t.state === 'decided' && !guidance?.sources) {
      guidance = guide(question, t.topic, true)
      const rule = guides[t.topic.id]
      const relevant = sources.filter(s => rule.title.test(s.title.replace(/\s/g, '')))
      sources = guidance?.sources ?? (relevant.length ? relevant : titleSearch(index, question, title => rule.title.test(title)))
    }
    const prompts = m.crisis || t.state === 'ambiguous' ? undefined
      : guidance?.prompts ?? boards.filter(b => b !== board)
    const topic: TopicReply = t.state === 'decided'
      ? { state: 'decided', id: t.topic.id, label: t.topic.label, verified: t.topic.verified,
          contacts: t.topic.verified ? pick(t.topic.contacts) : [], evidence: t.topic.verified ? t.topic.evidence : [], link: t.topic.link }
      : t.state === 'ambiguous' ? { state: 'ambiguous', options: t.topics.map(({ id, label }) => ({ id, label })) }
      : { state: 'none' }
    const first = documents.get(sources[0]?.url)
    const answer = first ? noticeAnswer(question, first, sources[0]) : null
    return { prompts, inquiry: guidance?.inquiry, crisis: m.crisis ? pick(data.crisis.contacts) : null, topic, majors: m.majors, sources, fallback, answer }
  }
}

export function createChatRoute(corpusPath: string, embed: Embed | null = modelEmbed) {
  let chat: ReturnType<typeof createChat> | undefined
  // 수집 전이라 파일이 없으면 학교 자료 없이 연락처만 답한다. 파일이 생기면 다음 요청부터 읽는다.
  const empty = createChat({ builtAt: '', docs: [] }, embed ?? undefined)
  return async (req: IncomingMessage, res: ServerResponse) => {
    const reply = (body: unknown, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    const invalid = () => reply({ error: '요청을 확인해 주세요.' }, 400)
    if (req.method !== 'POST' || req.url !== '/' || req.headers['content-type'] !== 'application/json' ||
      !['https://' + req.headers.host, 'http://' + req.headers.host].includes(req.headers.origin ?? '')) return invalid()
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 2048) return invalid()
    }
    let question: unknown
    try { question = JSON.parse(body)?.question } catch { return invalid() }
    if (typeof question !== 'string' || !question.trim()) return invalid()
    if (!chat && existsSync(corpusPath)) chat = createChat(JSON.parse(readFileSync(corpusPath, 'utf8')) as Corpus, embed ?? undefined)
    reply(await (chat ?? empty)(question))
  }
}
