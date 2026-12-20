// 문의처 찾기 화면. 채팅 뼈대는 assistant-ui(MIT) 프리미티브, 카드와 버튼은 shadcn/ui(MIT)다.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AccountMenu, AlertCenter, useChatAccount, WatchNotice } from './account/AlertCenter.tsx'
import { AnswerFeedback } from './feedback/AnswerFeedback.tsx'
import { CampusLinks, CampusBanner } from './campus/CampusSides.tsx'
import { summary } from './summary.ts'
import { MAX_QUESTION_LENGTH, questionLength, questionLimitMessage } from './search/question.ts'
import { questionGroup, type Campus, type Group } from './account/alerts.ts'
import {
  ActionBarPrimitive, AssistantRuntimeProvider, AuiIf, ComposerPrimitive, MessagePrimitive,
  ThreadPrimitive, useAuiState, useLocalRuntime, type ChatModelAdapter,
} from '@assistant-ui/react'
import { ArrowUp, ArrowUpRight, Check, Copy } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import contactList from './data/contacts.json' with { type: 'json' }
import topicData from './data/topics.json' with { type: 'json' }
import { suggestions } from './search/match.ts'
import type { ChatReply, Contact, Source, TopicData } from './types.ts'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { AuroraText } from '@/components/ui/aurora-text'
import { ShineBorder } from '@/components/ui/shine-border'
import moruStill from './assets/moru-orb.png'
import moruMotion from './assets/moru-orb.webp'

const MAIN_LINE = (contactList as Contact[]).find(c => c.id === 'main-line')!
const CHIPS = suggestions((topicData as TopicData).topics)

const failedAnswer = '답변을 불러오지 못했어요. 잠시 후 다시 질문해 주세요.'
const failedSummary = `${failedAnswer} 학교 대표전화 ${MAIN_LINE.dial}`

// 검색과 동시에 시작한 시간만 센다. 이미 기다린 답변에 지연을 더하지 않는다.
function waitForReadingBeat(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const cancel = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    signal.addEventListener('abort', cancel, { once: true })
  })
}

const adapterFor = (campus: Campus, group: Group, cohort: number | null, historyToken?: string,
  recordDemo?: (question:string, answer:string) => void): ChatModelAdapter => ({
  async run({ messages, abortSignal }) {
    const question = messages.at(-1)?.content.map(p => (p.type === 'text' ? p.text : '')).join(' ').trim() ?? ''
    const last = messages.at(-2)
    const prior = last?.role === 'assistant' ? last.metadata.custom.reply as ChatReply | undefined : undefined
    const previous = prior?.sources[0] && !prior.crisis ? {
      question: messages.at(-3)?.content.map(p => p.type === 'text' ? p.text : '').join(' ').slice(0, 180),
      url: prior.sources[0].url,
      topic: prior.topic.state === 'decided' ? prior.topic.id : undefined,
    } : undefined
    const start = performance.now()
    let reply: ChatReply | null = null
    try {
      const headers = new Headers({ 'Content-Type': 'application/json' })
      if (historyToken && !recordDemo) headers.set('Authorization', 'Bearer ' + historyToken)
      const body = JSON.stringify({question, previous, group, cohort, campus, demo: recordDemo ? true : undefined})
      const res = await fetch('/api/chat', {method:'POST', headers, body, signal:abortSignal})
      if (res.ok) reply = await res.json()
    } catch (error) {
      if (abortSignal.aborted) throw error
    }
    const elapsed = performance.now() - start
    const animate = !!reply && !reply.crisis && elapsed < 600 &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    if (animate && reply) {
      const remaining = (reply.sources.length ? 400 : 320) - elapsed
      if (remaining > 0) await waitForReadingBeat(remaining, abortSignal)
    }
    const text = reply ? summary(reply) : failedSummary
    if (reply && !reply.crisis && !abortSignal.aborted) recordDemo?.(question, text)
    const sameNotice = previous && previous.url === reply?.sources[0]?.url
    const priorGroup = sameNotice && last?.role === 'assistant' ? last.metadata.custom.group as Group : ''
    return { content: [{ type: 'text', text }], metadata: { custom: { reply, animate, question, group: questionGroup(question) || priorGroup } } }
  },
})

export function App() {
  return <AlertCenter><Chat /></AlertCenter>
}

function Chat() {
  const {thread} = useChatAccount()
  return <Conversation key={thread} />
}

function Conversation() {
  const {user, historyToken, recordDemo} = useChatAccount()
  const {campus = '', group = '', cohort = null} = user ?? {}
  const adapter = useMemo(() => adapterFor(campus, group, cohort, historyToken, recordDemo), [campus, group, cohort, historyToken, recordDemo])
  const runtime = useLocalRuntime(adapter)
  return (
    <MotionConfig reducedMotion="user">
      <AssistantRuntimeProvider runtime={runtime}>
        <ThreadPrimitive.Root className="moru-chat grid h-dvh overflow-clip bg-muted/40 dark:bg-background">
          <AccountMenu />
          <ThreadPrimitive.Viewport turnAnchor="top" autoScroll={false} className="moru-viewport relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain [overflow-anchor:none]">
            <main className="moru-center mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-6">
              <AuiIf condition={s => s.thread.isEmpty}><Welcome demo={!!recordDemo} /></AuiIf>
              <AuiIf condition={s => !s.thread.isEmpty}><h1 className="sr-only">모루와의 대화</h1></AuiIf>
              <ThreadPrimitive.Messages>
                {({ message }) => message.role === 'user'
                  ? <UserMessage />
                  : <BotMessage custom={message.metadata.custom} running={message.status?.type === 'running'} />}
              </ThreadPrimitive.Messages>
            </main>
          </ThreadPrimitive.Viewport>
          <div className="campus-side">
            <CampusBanner />
            <CampusLinks campus={campus} />
            <IntroLink />
          </div>
          <div className="moru-footer bg-background">
            <Composer />
          </div>
        </ThreadPrimitive.Root>
      </AssistantRuntimeProvider>
    </MotionConfig>
  )
}

const MoruOrb = ({ size, animated = false }: { size: number; animated?: boolean }) => (
  <picture className="block shrink-0" aria-hidden="true">
    {animated && <source media="(prefers-reduced-motion: no-preference)" type="image/webp" srcSet={moruMotion} />}
    <img src={moruStill} alt="" width={size} height={size}
      className={size === 72 ? 'drop-shadow-[0_7px_12px_rgba(40,71,212,0.18)]' : undefined} />
  </picture>
)

const welcomeColors = [
  'light-dark(#ff0080, #ff87c8)', 'light-dark(#7928ca, #c198ff)',
  'light-dark(#0070f3, #7195ff)', 'light-dark(#008ec7, #5adeff)',
]

const onboardingUrl = (() => {
  const configured = import.meta.env.VITE_ONBOARDING_URL?.trim()
  if (import.meta.env.DEV) return configured || 'http://127.0.0.1:5173/'
  const fallback = 'https://moru-onboarding.vercel.app/'
  if (!configured || !URL.canParse(configured)) return fallback
  const url = new URL(configured)
  const local = /^(?:127\.|0\.0\.0\.0$|\[::1\]$)|(?:^|\.)localhost\.?$/.test(url.hostname)
  return url.protocol === 'https:' && !local ? url.href : fallback
})()

const IntroLink = () => (
  <a className="moru-intro" href={onboardingUrl}
    target="_blank" rel="noopener noreferrer" aria-label="모루 소개 (새 탭)">
    모루 소개 <ArrowUpRight size={14} aria-hidden />
  </a>
)

const Welcome = ({demo}: {demo:boolean}) => (
  <div className="my-auto flex flex-col items-center gap-4 text-center">
    <MoruOrb size={72} animated />
    <h1 className="text-2xl font-bold tracking-tight"><AuroraText colors={welcomeColors}>어디에 물어봐야 할까요?</AuroraText></h1>
    <p className="text-sm text-muted-foreground [word-break:keep-all]">{demo
      ? '‘기숙사’를 누른 뒤 공지에서 ‘변경되면 알려줘’를 선택해 보세요.'
      : '중부대학교 공지와 문의처를 찾아드려요.'}</p>
    <Chips items={CHIPS} />
    <IntroLink />
  </div>
)

const Chips = ({ items }: { items: { id: string; label: string }[] }) => (
  <div className="flex flex-wrap justify-center gap-2">
    {items.map(t => (
      <div key={t.id}>
        <ThreadPrimitive.Suggestion prompt={t.label} send asChild>
          <Button variant="outline" size="sm" className="rounded-full">{t.label}</Button>
        </ThreadPrimitive.Suggestion>
      </div>
    ))}
  </div>
)

const UserMessage = () => (
  <MessagePrimitive.Root className="flex scroll-mt-4 justify-end">
    <div className="max-w-[85%] [overflow-wrap:anywhere] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-primary-foreground dark:bg-secondary dark:text-secondary-foreground"><MessagePrimitive.Parts /></div>
  </MessagePrimitive.Root>
)

function BotMessage({ custom, running }: { custom: Record<string, unknown>; running: boolean }) {
  const reply = custom.reply as ChatReply | null | undefined
  const root = useRef<HTMLDivElement>(null)
  // 한 번 조작한 답변은 포커스가 빠져도 등장 효과를 다시 재생하지 않는다.
  const [interacted, setInteracted] = useState(false)
  const reveal = custom.animate && !interacted
  // 긴 답변이 채워져도 방금 보낸 질문과 첫 문장을 한 화면에서 읽을 수 있게 한다.
  useLayoutEffect(() => {
    if (running) return
    const message = root.current
    if (!message || message.nextElementSibling) return
    const frame = requestAnimationFrame(() => {
      message.previousElementSibling?.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
    return () => cancelAnimationFrame(frame)
  }, [running])
  return (
    <MessagePrimitive.Root ref={root} className="flex items-start gap-2.5">
      <MoruOrb size={28} animated={running} />
      <div className={`min-w-0 flex-1 space-y-3${reveal ? ' chat-reveal' : ''}`}
        onFocusCapture={reveal ? () => setInteracted(true) : undefined}>
        {running ? (
          <p role="status" className="flex min-h-7 items-center gap-2 text-sm text-muted-foreground">
            학교 공지와 문의처를 찾고 있어요
            <span className="search-dots" aria-hidden="true"><i /><i /><i /></span>
          </p>
        ) : reply ? <ReplyView reply={reply} group={custom.group as Group} /> : <Failed />}
        {reply?.historyFailed && <p className="text-xs text-muted-foreground">이 답변은 대화 기록에 저장하지 못했어요.</p>}
        {!running && <AnswerActions reply={reply} question={typeof custom.question === 'string' ? custom.question : ''} />}
      </div>
    </MessagePrimitive.Root>
  )
}

const answerTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit', hour12: true,
})

function AnswerActions({reply,question}: {reply?: ChatReply | null; question:string}) {
  const createdAt = useAuiState(s => s.message.createdAt)
  const {recordDemo} = useChatAccount()
  const feedbackId = reply?.crisis || recordDemo ? undefined : reply?.feedbackId
  return (
    <ActionBarPrimitive.Root className="-ml-2 flex flex-wrap items-center gap-1.5 text-muted-foreground">
      <CopyButton answer value={reply ? summary(reply) : failedSummary} />
      {feedbackId && <AnswerFeedback key={feedbackId} id={feedbackId} question={question} />}
      <time dateTime={createdAt.toISOString()} className="text-[13px] leading-none tabular-nums">
        {answerTime.format(createdAt)}
      </time>
    </ActionBarPrimitive.Root>
  )
}

// 같은 부서의 번호 여러 개(도서관 행정실과 대출·반납 등)는 카드 하나로 묶는다. 묶음의 첫 번호가 대표 번호다.
const grouped = (contacts: Contact[]) =>
  contacts.filter((c, i) => contacts.findIndex(o => o.name === c.name) === i).map(c => contacts.filter(o => o.name === c.name))

// 위기 카드, 관련 공지, 추가 문의처 순서다. 관련 공지가 없으면 제목 없이 연락처만 보여 준다.
function ReplyView({ reply, group }: { reply: ChatReply; group: Group }) {
  const { topic, majors, sources } = reply
  const lost = topic.state === 'none' && !majors.length && !reply.crisis
  const contacts = topic.state === 'decided' || majors.length > 0 || lost
  return (
    <>
      {reply.crisis && <CrisisCard contacts={reply.crisis} />}
      {!reply.crisis && !sources.length && topic.state === 'decided' && (
        <p>관련 공지를 찾지 못했어요.{reply.inquiry && <> 전화할 때 이렇게 물어보세요.<br />“{reply.inquiry}”</>}</p>
      )}
      {reply.answer && <p role="status" className="whitespace-pre-line leading-7">{reply.answer}{reply.generated && <span className="block text-xs text-muted-foreground">AI가 첫 번째 자료를 요약했어요.</span>}</p>}
      {sources.length > 0 && <Notices items={sources} group={group} />}
      {!!reply.prompts?.length && (
        <section aria-label="추천 질문">
          <Chips items={reply.prompts.map(label => ({ id: label, label }))} />
        </section>
      )}
      {sources.length > 0 && contacts && <p className="pt-2 text-sm font-semibold text-muted-foreground">추가 문의처</p>}
      {topic.state === 'decided' && topic.verified && (
        <>
          <p>{topic.label} 문의는 여기로 하면 돼요.</p>
          {grouped(topic.contacts).map(([c, ...more], i) => <ContactCard key={c.id} contact={c} more={more} shine={i === 0} />)}
          {topic.link && <Button variant="link" className="px-0" asChild><a href={topic.link.href}>{topic.link.label}</a></Button>}
        </>
      )}
      {topic.state === 'decided' && !topic.verified && (
        <>
          <p>{topic.label} 담당 부서를 찾지 못했어요. 학교 대표전화로 문의해 주세요.</p>
          <ContactCard contact={reply.fallback} />
        </>
      )}
      {topic.state === 'ambiguous' && (<><p>어떤 내용을 찾으세요?</p><Chips items={topic.options} /></>)}
      {majors.length > 0 && (<><p>전공 사무실 번호예요.</p>{grouped(majors).map(([c, ...more]) => <ContactCard key={c.id} contact={c} more={more} />)}</>)}
      {lost && (
        <>
          <p>{sources.length ? '담당 부서가 궁금하다면 학교 대표전화로 문의해 주세요.' : '관련 공지와 문의처를 찾지 못했어요. 다른 단어로 질문하거나 학교 대표전화로 문의해 주세요.'}</p>
          <ContactCard contact={reply.fallback} />
          {!sources.length && !reply.prompts?.length && <Chips items={CHIPS} />}
        </>
      )}
    </>
  )
}

const Failed = () => (
  <>
    <p>{failedAnswer}</p>
    <ContactCard contact={MAIN_LINE} />
  </>
)

const CrisisCard = ({ contacts }: { contacts: Contact[] }) => (
  <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4 dark:border-rose-900 dark:bg-rose-950/40">
    <p className="font-semibold text-rose-900 dark:text-rose-100">혼자 견디지 않아도 돼요. 지금 바로 이야기할 수 있는 곳이에요.</p>
    {contacts.map(c => <ContactCard key={c.id} contact={c} />)}
  </div>
)

// 번호는 바로 걸 수 있는 dial만 보여 준다. 학교 표의 범위 표기(1089~91)는 전화번호처럼 보이지 않는다.
function ContactCard({ contact, more = [], shine }: { contact: Contact; more?: Contact[]; shine?: boolean }) {
  return (
    <Card className="relative gap-3 overflow-hidden p-4">
      {shine && <ShineBorder shineColor={['#4f7cff', '#2fbf9b', '#a78bfa']} />}
      <div>
        <p className="font-semibold">{contact.name}</p>
        {contact.detail && <p className="text-sm text-muted-foreground">{contact.detail}</p>}
      </div>
      <p className="text-xl font-bold tracking-tight tabular-nums">{contact.dial}</p>
      <div className="flex gap-2">
        <Button className="flex-1" asChild><a href={`tel:${contact.dial}`}>전화 걸기</a></Button>
        <CopyButton value={contact.dial} />
      </div>
      {more.map(c => (
        <div key={c.id} className="flex items-center justify-between gap-3 border-t pt-3">
          <div>
            {c.detail && <p className="text-sm text-muted-foreground">{c.detail}</p>}
            <p className="font-semibold tabular-nums">{c.dial}</p>
          </div>
          <Button variant="outline" asChild><a href={`tel:${c.dial}`} aria-label={`${c.detail ?? c.name} 전화 걸기`}>전화</a></Button>
        </div>
      ))}
    </Card>
  )
}

function CopyButton({ value, answer = false }: { value: string; answer?: boolean }) {
  const [result, setResult] = useState<'copied' | 'failed'>()
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copied = result === 'copied'
  const Icon = copied ? Check : Copy
  const copy = async () => {
    let ok = false
    try {
      await navigator.clipboard.writeText(value)
      ok = true
    } catch {
      // 클립보드를 지원하지 않거나 권한이 거부된 경우도 같은 위치에서 안내한다.
    }
    clearTimeout(timer.current)
    setResult(ok ? 'copied' : 'failed')
    timer.current = window.setTimeout(() => setResult(undefined), ok ? 1800 : 3500)
  }
  return <span className="relative inline-flex">
    {answer
      ? <Button variant="ghost" size="icon" aria-label="답 복사" onClick={copy}
          title={copied ? '복사했어요' : '답 복사'} data-copied={copied || undefined}
          className="cursor-pointer pointer-coarse:size-10 pointer-coarse:-ml-1">
          <Icon aria-hidden="true" strokeWidth={1.7} />
        </Button>
      : <Button variant="outline" onClick={copy}>{copied ? '복사됨' : '번호 복사'}</Button>}
    <span role="status" className={result === 'failed'
      ? `absolute bottom-full mb-1 rounded-lg bg-foreground px-3 py-2 text-xs whitespace-nowrap text-background ${answer ? 'left-0' : 'right-0'}`
      : 'sr-only'}>
      {result === 'failed' ? '복사하지 못했어요.' : copied ? (answer ? '답변을 복사했어요.' : '번호를 복사했어요.') : ''}
    </span>
  </span>
}

// 공지 카드. 공지 본문에 적힌 문의 번호 줄은 그대로 옮기고 그 번호로 바로 걸게 한다.
const Notices = ({ items, group }: { items: Source[]; group: Group }) => (
  <section aria-label="관련 공지" className="chat-notices space-y-2">
    <p className="text-sm font-semibold text-muted-foreground">관련 {items.some(s => s.board === '학교 안내') ? '자료' : '공지'} {items.length}건</p>
    {items.map(s => (
      <Card key={s.url} className="gap-2 p-4">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <p className="text-xs text-muted-foreground">{[s.board, s.date].filter(Boolean).join(' · ')}</p>
          <WatchNotice source={s} group={group} />
        </div>
        <a href={s.url} target="_blank" rel="noreferrer" className="font-medium underline-offset-2 hover:underline">{s.title}</a>
        {s.excerpt && <p className="line-clamp-3 text-sm text-muted-foreground">{s.excerpt}</p>}
        {s.ask.map(a => (
          <div key={a.text} className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2">
            <p className="min-w-0 text-sm"><span className="text-[var(--moru-label)]">공지에 나온 연락처 </span>{a.text}</p>
            <Button variant="outline" size="sm" asChild><a href={`tel:${a.dial}`} aria-label={`${a.text} 전화 걸기`}>전화</a></Button>
          </div>
        ))}
      </Card>
    ))}
  </section>
)

function Composer() {
  const length = useAuiState(s => questionLength(s.composer.text))
  const tooLong = length > MAX_QUESTION_LENGTH
  const showCount = length >= MAX_QUESTION_LENGTH * 0.9
  return <ComposerPrimitive.Root aria-label="모루에 질문하기" className="moru-center mx-auto w-full max-w-2xl px-4"
    onSubmit={event => { if (tooLong) event.preventDefault() }}>
    {showCount && <p id="moru-question-length" className="mb-1 px-3 text-right text-xs text-muted-foreground">
      {tooLong ? <span role="alert" className="text-[var(--moru-danger)]">
        {questionLimitMessage} {(length - MAX_QUESTION_LENGTH).toLocaleString('ko-KR')}자 줄여 주세요.
      </span> : length.toLocaleString('ko-KR') + ' / ' + MAX_QUESTION_LENGTH.toLocaleString('ko-KR') + '자'}
    </p>}
    <div className="flex items-end gap-3 rounded-[28px] border bg-background py-[7px] pr-[7px] pl-5 transition-colors focus-within:border-foreground/40">
      <ComposerPrimitive.Input aria-label="질문 입력" placeholder="모루에게 물어보세요" rows={1}
        aria-invalid={tooLong} aria-describedby={showCount ? 'moru-question-length' : undefined}
        className="my-2 max-h-30 min-h-6 min-w-0 flex-1 resize-none bg-transparent text-base leading-6 outline-none placeholder:text-muted-foreground" />
      <ComposerPrimitive.Send asChild disabled={tooLong}>
        <Button size="icon" aria-label="보내기" title="보내기"
          className="size-10 cursor-pointer rounded-full bg-foreground text-background hover:bg-foreground/90 disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100">
          <ArrowUp className="size-5" strokeWidth={2.25} aria-hidden="true" />
        </Button>
      </ComposerPrimitive.Send>
    </div>
  </ComposerPrimitive.Root>
}
