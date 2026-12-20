// POST /api/chat. 회원이 저장에 동의한 경우에만 일반 질문과 답변을 기록한다.
import { questionTopic } from './feedback.ts'
import { summary } from '../src/chat/summary.ts'
import { MAX_QUESTION_LENGTH, questionLength, questionLimitMessage } from '../src/chat/search/question.ts'
import { corpusReader } from './corpus.ts'
import { noticeDates } from './notice-tracking.ts'
import { todayKst, campusOf, campuses, type Campus, dateFor, groups, isCohort, questionGroup, type Group } from '../src/chat/account/alerts.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import contactList from '../src/chat/data/contacts.json' with { type: 'json' }
import topicData from '../src/chat/data/topics.json' with { type: 'json' }
import { matchQuestion, normalize, withSemantic } from '../src/chat/search/match.ts'
import { buildIndex, dot, hybrid, search, titleSearch } from '../src/chat/search/rank.ts'
import type { ChatReply, Contact, Corpus, Source, Topic, TopicData, TopicReply, PreviousTurn } from '../src/chat/types.ts'
import { embed as modelEmbed, type Embed } from './embed.ts'

import type { LocalModel } from './local-model.ts'
import { creditAnswer, noticeAnswer, scheduleAnswer } from './notice-answer.ts'
import { createGuidance, guides } from './guides.ts'

const contacts = contactList as Contact[]
const data = topicData as TopicData
const pick = (ids: string[], chung: boolean) => ids.flatMap(id =>
  contacts.filter(c => c.id === (chung && c.campus !== 'national' ? 'chung-' + id : id)))
const topicText = (t: Topic) => `${t.label}. ${t.description}. ${t.keywords.join(', ')}`
const decode = (s: string) => {
  const b = Buffer.from(s, 'base64')
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
}

// embed가 없으면(단위 테스트) 키워드와 글자 조각 검색만 쓴다.
export function createChat(corpus: Corpus, embed?: Embed, model?: LocalModel) {
  const documents = new Map(corpus.docs.map(doc => [doc.url, doc]))
  const shared = buildIndex(corpus.docs)
  const scopes = (['', ...campuses] as const).map(campus => {
    const index = { ...shared, campus }
    return { index, guide: createGuidance(index, data.topics) }
  })
  const boards = [...new Set(corpus.docs.map(d => d.board).filter((b): b is string => !!b?.endsWith('공지')))]
  const vectors = corpus.docs.flatMap(d => (d.vectors ?? []).map(decode))
  // 벡터가 조각과 하나씩 맞을 때만 하이브리드 검색을 쓴다. 벡터 없는 옛 자료 묶음은 글자 조각 검색으로 간다.
  const aligned = vectors.length > 0 && vectors.length === shared.entries.length
  let topicVectors: Promise<Float32Array[]> | undefined
  const creditGuide = corpus.docs.find(doc => doc.board === '학교 안내' && doc.title.includes('수강신청') && doc.text.includes('수강신청 가능학점'))
  return async (input: string, previous?: PreviousTurn, signal?: AbortSignal, group: Group = '', cohort: number | null = null, profileCampus: Campus = ''): Promise<ChatReply> => {
    const requested = campusOf(input)
    let campus = requested || profileCampus
    const question = requested ? input.replace(/(?:고양(?:창의)?|충청(?:국제)?)(?:\s*캠퍼스)?(?:에서|의|은|는)?/, '').trim() || input.trim() : input.trim()
    const budget = model ? AbortSignal.timeout(15000) : undefined
    const modelSignal = budget && signal ? AbortSignal.any([budget, signal]) : budget
    const m = matchQuestion(question, data, campus === campuses[1] ? contacts.filter(c => c.campus !== 'goyang') : contacts)
    let t = m.topic
    // 직전 공지의 URL만 로컬 자료에서 찾는다. 외부 주소를 요청하지 않는다.
    const previousDoc = previous && documents.get(previous.url)
    const creditQuery = /학점/.test(question) && /수강|신청|최대|최소|몇\s*학점까지/.test(question)
      && !/계절|졸업|장학|간호|성적|경고|이월|인정|재입학|편입|교양|전공|(?:9|1\d)\s*학기/.test(question)
    const credit = creditGuide && !m.crisis && (creditQuery ||
      (previousDoc === creditGuide && /^(?:그럼\s*)?(?:20)?\d{2}\s*학번(?:은|는|도)?[?？]?$/.test(question)))
      ? creditAnswer(question, creditGuide, cohort) : undefined
    const shortQuestion = normalize(question).replace(/^(?:그럼|그러면|그건|그거|혹시|거기|그런데|근데)/, '')
    const contactFollow = /^(?:전화번호|연락처|문의처|번호|전화)(?:은|는|가|도|를)?좀?(?:알려줘요?|알려주세요|뭐야|뭐예요|어디야|어디예요|요)?$/.test(shortQuestion)
    const follow = previousDoc && (!requested || !campusOf(previousDoc.title) || requested === campusOf(previousDoc.title)) && !m.crisis && !m.majors.length &&
      (contactFollow || /^(?:언제|어디|어떻게|얼마|몇시|무슨서류|신청(?:기간|방법|대상)|마감|대상|비용|방법|준비물|필요한서류|(?:재학생|복학생|신입생|편입생|수시|정시)(?:은|는|도|의|$))/.test(shortQuestion))
      && (t.state === 'none' || (t.state === 'decided' && t.topic.id === previous?.topic) ||
        (previous?.topic === 'dorm' && /복학생/.test(question) && !/휴학|자퇴|등록금|수강|장학/.test(question)))
    if (follow) {
      if (!requested) campus = campusOf(previousDoc.title) || campus
      const prior = data.topics.find(item => item.id === previous?.topic)
      t = prior ? { state: 'decided', topic: prior } : { state: 'none' }
    }
    const { index, guide } = scopes.find(s => s.index.campus === campus)!
    const boardQuery = question.replace(/\s/g, '').replace(/공지(사항)?$/, '')
    const board = boards.find(b => b === boardQuery + '공지' || (b === '비교과공지' && boardQuery === '비교과프로그램'))
    const transferChange = !m.crisis && !follow && /전과/.test(question) && /승인|발표/.test(question) && /변경|바뀌|바뀐|미뤄|연기/.test(question)
    let guidance = m.crisis || board || transferChange ? undefined : guide(question, t.state === 'decided' ? t.topic : undefined)
    let sources: Source[] | undefined = board ? titleSearch(index, question, (_, doc) => doc.board === board) : guidance?.sources
    if (transferChange) {
      const year = question.match(/20\d\d/)?.[0]
      const semester = question.match(/([12])\s*학기/)?.[1]
      sources = titleSearch(index, question, title => /전과/.test(title) && /승인|발표/.test(title) && /변경/.test(title)
        && (!year || title.includes(year)) && (!semester || title.includes(semester + '학기')))
      t = {state:'none'}
    }
    if (board) t = { state: 'none' }
    if (guidance?.sources) t = { state: 'decided', topic: guidance.topic }
    if (follow) sources = titleSearch(index, question, (_, d) => d === previousDoc)
    if (credit) {
      t = { state:'decided', topic:data.topics.find(item => item.id === 'courses')! }
      guidance = undefined
      sources = titleSearch(index, question, (_, doc) => doc === creditGuide)
    }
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
    // 단답형 중의어는 직접 되묻는다. 긴 표현을 분류할 때만 로컬 모델을 보조로 사용한다.
    if (model && !board && !follow && !transferChange && !m.crisis && !m.majors.length && question.length >= 7 &&
        t.state !== 'decided' && (t.state === 'ambiguous' || /학교|대학|학기|학비|캠퍼스|수업|학과|학생|학점|강의|교내/.test(question))) {
      try {
        const id = await model.classify(question, data.topics, modelSignal)
        const resolved = data.topics.find(item => item.id === id)
        if (resolved) {
          t = { state: 'decided', topic: resolved }
          if (id === 'leave' && /쉬|중단/.test(question)) {
            guidance = guide('휴학 신청', resolved)
            sources = guidance?.sources
          }
        } else if (t.state === 'none') sources = []
      } catch { signal?.throwIfAborted() }
    }
    if (m.crisis || t.state === 'ambiguous') sources = []
    if (!sources) sources = search(index, question)
    if (!credit && !m.crisis && !board && !follow && t.state === 'decided' && !guidance?.sources) {
      guidance = guide(question, t.topic, true)
      const rule = guides[t.topic.id]
      const relevant = sources.filter(s => rule.title.test(s.title.replace(/\s/g, '')))
      sources = guidance?.sources ?? (relevant.length ? relevant : titleSearch(index, question, title => rule.title.test(title)))
    }
    const prompts = m.crisis || t.state === 'ambiguous' ? undefined
      : guidance?.prompts ?? boards.filter(b => b !== board)
    // 세부 조건이 일치할 때만 순서를 바꾼다. 동점이면 검색 순위를 유지한다.
    if (!follow && !board && sources.length > 1) {
      const terms = normalize(question).match(/20\d\d|[12]학기|[12]차|동계|하계|신입생|복학생|재학생|교내|교외|일반유형|국가근로|국가장학|정정|환불|분할|잔류|입대휴학/g) ?? []
      const score = (source: Source) => terms.filter(term => normalize(source.title).includes(term)).length
      if (terms.length) sources.sort((a, b) => score(b) - score(a))
    }
    const sourceCampus = sources[0] && campusOf(sources[0].title)
    const chung = (sourceCampus || campus) === campuses[1]
    const [fallback] = pick(['main-line'], chung)
    const department = t.state === 'decided' && t.topic.verified ? pick(t.topic.contacts, chung) : []
    const topic: TopicReply = t.state === 'decided'
      ? { state: 'decided', id: t.topic.id, label: t.topic.label, verified: department.length > 0,
          contacts: department, evidence: chung ? department.slice(0,1).map(c => ({url:c.source, title:'충청국제캠퍼스 행정부서', checkedAt:c.checkedAt})) : t.topic.evidence,
          link: chung ? undefined : t.topic.link }
      : t.state === 'ambiguous' ? { state: 'ambiguous', options: t.topics.map(({ id, label }) => ({ id, label })) }
      : { state: 'none' }
    const first = documents.get(sources[0]?.url)
    const personalized = first && /생활관/.test(first.title) && /재학생|복학생|신입생|편입생/.test(group)
      && !questionGroup(question) && !/전체|모든|수시|정시|학생별/.test(question)
    const noticeQuestion = follow && contactFollow ? '문의처' : personalized ? group + ' ' + question : question
    const schedule = first?.poster ? '이미지로 올라온 공지예요. 자세한 내용은 아래 학교 공지 원문에서 확인해 주세요.'
      : first ? scheduleAnswer(noticeQuestion, first)
      : transferChange ? '해당 학기의 전과 승인 일정 변경 공지를 찾지 못했어요.' : undefined
    const fallbackAnswer = credit ?? schedule ?? (first ? noticeAnswer(noticeQuestion, first, sources[0], chung) : null)
    let generated: string | undefined
    const table = credit || schedule || fallbackAnswer?.includes('신청 기간이에요.')
    if (model && first && !modelSignal?.aborted && !m.crisis && !m.majors.length && !board && !fallbackAnswer?.includes('첨부파일을 확인') &&
        !/전화|연락처|문의처/.test(noticeQuestion) && !table) {
      try {
        generated = await model.answer(question, first, follow ? previous?.question : undefined, modelSignal)
      } catch { signal?.throwIfAborted() }
    }
    const content = generated ?? fallbackAnswer
    sources = sources.map(source => {
      const doc = documents.get(source.url)
      return doc?.board?.endsWith('공지') ? {...source, dates:noticeDates(doc)} : source
    })
    const deadline = !contactFollow && dateFor(sources[0]?.dates, questionGroup(question) || group)
    const answer = deadline && deadline < todayKst() && content
      ? `이 공지의 신청 기간은 ${deadline}에 끝났어요.\n${content}` : content
    return { generated: !!generated, prompts, inquiry: guidance?.inquiry, crisis: m.crisis ? pick(data.crisis.contacts, chung) : null, topic, majors: m.majors, sources, fallback, answer }
  }
}

type ChatServices = {
  remember?: (req: IncomingMessage, question: string, answer: string) => Promise<boolean>
  feedback?: {offer: (reply: ChatReply, question: string) => string | undefined}
  countQuestion?: (topic: string) => Promise<void>
}
export function createChatRoute(corpusPath: string | (() => Corpus), embed: Embed | null = modelEmbed, model?: LocalModel,
  {remember, feedback, countQuestion}: ChatServices = {}) {
  const read = typeof corpusPath === 'string' ? corpusReader(corpusPath) : corpusPath
  let indexed: Corpus | undefined
  let chat: ReturnType<typeof createChat> | undefined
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
      // JSON 이스케이프와 직전 대화 정보는 질문 글자 수에 포함하지 않는다.
      if (body.length > 32 * 1024) return reply({ error: questionLimitMessage }, 413)
    }
    let input: unknown
    let demo = false
    let campus: Campus = ''
    let group: Group = ''
    let cohort: number | null = null
    let previous: PreviousTurn | undefined
    try {
      const parsed = JSON.parse(body)
      demo = parsed?.demo === true
      input = parsed?.question
      if (campuses.includes(parsed?.campus)) campus = parsed.campus
      if (groups.includes(parsed?.group)) group = parsed.group
      if (isCohort(parsed?.cohort)) cohort = parsed.cohort
      const p = parsed?.previous
      if (typeof p?.question === 'string' && typeof p.url === 'string' && p.url.length <= 500)
        previous = { question: p.question.slice(0, 180), url: p.url, topic: typeof p.topic === 'string' ? p.topic : undefined }
    } catch { return invalid() }
    if (typeof input !== 'string' || !input.trim()) return invalid()
    const question = input.trim()
    if (questionLength(question) > MAX_QUESTION_LENGTH) return reply({ error: questionLimitMessage }, 413)
    const corpus = read()
    if (!chat || indexed !== corpus) {
      chat = createChat(corpus, embed ?? undefined, model)
      indexed = corpus
    }
    const controller = new AbortController()
    res.once?.('close', () => controller.abort())
    const result = await chat(question, previous, controller.signal, group, cohort, campus)
    // 체험도 같은 자료를 검색하되, 통계와 회원 기록에는 남기지 않는다.
    if (res.destroyed) return
    if (demo) return reply(result)
    if (!result.crisis && feedback) result.feedbackId = feedback.offer(result, question)
    if (!result.crisis && req.headers.authorization && remember) {
      // History is optional. A failed write must not hide the answer.
      const stored = await remember(req, question, summary(result)).catch(() => false)
      if (!stored) result.historyFailed = true
    }
    if (res.destroyed) return
    reply(result)
    // Send the answer first. Statistics must not delay it or trigger a second response.
    if (countQuestion) await countQuestion(questionTopic(result)).catch(() => {
      console.warn('누적 질문 수를 저장하지 못했습니다.')
    })
  }
}
