// 문의처 찾기 화면. 채팅 뼈대는 assistant-ui(MIT) 프리미티브, 카드와 버튼은 shadcn/ui(MIT)다.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AccountMenu, AlertCenter, useChatAccount, WatchNotice } from './AlertCenter.tsx'
import { CampusLinks, CampusBanner } from './CampusSides.tsx'
import { summary } from './summary.ts'
import { questionGroup, type Group } from './alerts.ts'
import {
  ActionBarPrimitive, AssistantRuntimeProvider, AuiIf, ComposerPrimitive, MessagePrimitive,
  ThreadPrimitive, useAuiState, useLocalRuntime, type ChatModelAdapter,
} from '@assistant-ui/react'
import { Check, Copy } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import contactList from './data/contacts.json' with { type: 'json' }
import topicData from './data/topics.json' with { type: 'json' }
import { suggestions } from './match.ts'
import type { ChatReply, Contact, Source, TopicData } from './types.ts'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { AuroraText } from '@/components/ui/aurora-text'
import { ShineBorder } from '@/components/ui/shine-border'
import moruStill from './moru-orb.png'
import moruMotion from './moru-orb.webp'

const MAIN_LINE = (contactList as Contact[]).find(c => c.id === 'main-line')!
const CHIPS = suggestions((topicData as TopicData).topics)

const failedSummary = `지금 답을 가져오지 못했어요. 대표전화 ${MAIN_LINE.dial}`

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

const adapterFor = (group: Group, cohort: number | null, historyToken?: string): ChatModelAdapter => ({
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
      if (historyToken) headers.set('Authorization', 'Bearer ' + historyToken)
      const res = await fetch('/api/chat', { method: 'POST', headers, body: JSON.stringify({ question, previous, group, cohort }), signal: abortSignal })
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
    return { content: [{ type: 'text', text: reply ? summary(reply) : failedSummary }], metadata: { custom: { reply, animate, group: questionGroup(question) } } }
  },
})

export function App() {
  return <AlertCenter><Chat /></AlertCenter>
}

function Chat() {
  const { user, historyToken, thread } = useChatAccount()
  return <Conversation key={thread} group={user?.group ?? ''} cohort={user?.cohort ?? null} historyToken={historyToken} />
}

function Conversation({group, cohort, historyToken}: {group: Group; cohort: number | null; historyToken?: string}) {
  const adapter = useMemo(() => adapterFor(group, cohort, historyToken), [group, cohort, historyToken])
  const runtime = useLocalRuntime(adapter)
  return (
    <MotionConfig reducedMotion="user">
      <AssistantRuntimeProvider runtime={runtime}>
        <ThreadPrimitive.Root className="moru-chat flex h-dvh flex-col bg-muted/40">
          <AccountMenu />
          <ThreadPrimitive.Viewport turnAnchor="top" autoScroll={false} className="moru-viewport relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain [overflow-anchor:none]">
            <div className="moru-columns">
              <CampusLinks />
              <div className="moru-center mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 pt-[max(env(safe-area-inset-top),24px)] pb-6">
                <AuiIf condition={s => s.thread.isEmpty}><Welcome /></AuiIf>
                <ThreadPrimitive.Messages>
                  {({ message }) => message.role === 'user'
                    ? <UserMessage />
                    : <BotMessage custom={message.metadata.custom} running={message.status?.type === 'running'} />}
                </ThreadPrimitive.Messages>
              </div>
              <CampusBanner />
            </div>
          </ThreadPrimitive.Viewport>
          <div className="bg-background pt-3 pb-[max(env(safe-area-inset-bottom),12px)]">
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

const Welcome = () => (
  <div className="my-auto flex flex-col items-center gap-4 text-center">
    <MoruOrb size={72} animated />
    <h1 className="text-2xl font-bold tracking-tight"><AuroraText>어디에 물어봐야 할까요?</AuroraText></h1>
    <p className="text-sm text-muted-foreground">고양창의캠퍼스 공지와 문의처를 찾아드려요.</p>
    <Chips items={CHIPS} />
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
    <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-primary-foreground"><MessagePrimitive.Parts /></div>
  </MessagePrimitive.Root>
)

function BotMessage({ custom, running }: { custom: Record<string, unknown>; running: boolean }) {
  const reply = custom.reply as ChatReply | null | undefined
  const root = useRef<HTMLDivElement>(null)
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
      <div className={`min-w-0 flex-1 space-y-3${custom.animate ? ' chat-reveal' : ''}`}>
        {running ? (
          <p role="status" className="flex min-h-7 items-center gap-2 text-sm text-muted-foreground">
            학교 공지와 문의처를 찾고 있어요
            <span className="search-dots" aria-hidden="true"><i /><i /><i /></span>
          </p>
        ) : reply ? <ReplyView reply={reply} group={custom.group as Group} /> : <Failed />}
        {reply?.historyFailed && <p className="text-xs text-muted-foreground">이 답변은 대화 기록에 저장하지 못했어요.</p>}
        <AnswerActions />
      </div>
    </MessagePrimitive.Root>
  )
}

const answerTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit', hour12: true,
})

function AnswerActions() {
  const createdAt = useAuiState(s => s.message.createdAt)
  const copied = useAuiState(s => s.message.isCopied)
  const Icon = copied ? Check : Copy
  return (
    <ActionBarPrimitive.Root hideWhenRunning className="-ml-2 flex items-center gap-1.5 text-muted-foreground">
      <ActionBarPrimitive.Copy asChild copiedDuration={1800}>
        <Button variant="ghost" size="icon" aria-label="답 복사" title={copied ? '복사했어요' : '답 복사'}
          className="cursor-pointer pointer-coarse:size-10 pointer-coarse:-ml-1">
          <Icon aria-hidden="true" strokeWidth={1.7} />
        </Button>
      </ActionBarPrimitive.Copy>
      <span className="sr-only" aria-live="polite">{copied ? '답변을 복사했어요.' : ''}</span>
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
      {reply.answer && <p role="status" className="whitespace-pre-line leading-7">{reply.answer}{reply.generated && <span className="block text-xs text-muted-foreground">모루 AI 요약 · 첫 번째 자료 기준</span>}</p>}
      {sources.length > 0 && <Notices items={sources} group={group} />}
      {!!reply.prompts?.length && (
        <section aria-label="추천 질문" className="space-y-2">
          <p>{topic.state === 'decided' ? `${topic.label} 관련 질문` : '게시판별로 공지를 볼 수 있어요.'}</p>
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
          <p>{topic.label} 담당 부서는 확인 중이에요. 대표전화로 물어보면 담당 부서로 연결해 줘요.</p>
          <ContactCard contact={reply.fallback} />
        </>
      )}
      {topic.state === 'ambiguous' && (<><p>어느 쪽인가요?</p><Chips items={topic.options} /></>)}
      {majors.length > 0 && (<><p>전공 사무실 번호예요.</p>{grouped(majors).map(([c, ...more]) => <ContactCard key={c.id} contact={c} more={more} />)}</>)}
      {lost && (
        <>
          <p>{sources.length ? '담당 부서는 대표전화로 물어보면 연결해 줘요.' : '아직 모르는 질문이에요. 대표전화로 물어보세요.'}</p>
          <ContactCard contact={reply.fallback} />
          {!sources.length && !reply.prompts?.length && <Chips items={CHIPS} />}
        </>
      )}
    </>
  )
}

const Failed = () => (
  <>
    <p>지금 답을 가져오지 못했어요. 대표전화로 물어보세요.</p>
    <ContactCard contact={MAIN_LINE} />
  </>
)

const CrisisCard = ({ contacts }: { contacts: Contact[] }) => (
  <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4">
    <p className="font-semibold text-rose-900">혼자 견디지 않아도 돼요. 지금 바로 이야기할 수 있는 곳이에요.</p>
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

// Spell UI copy-button은 라이선스를 확인하지 못해 shadcn Button과 클립보드 API로 만든다.
function CopyButton({ value }: { value: string }) {
  const [done, setDone] = useState(false)
  const copy = async () => {
    await navigator.clipboard?.writeText(value)
    setDone(true)
    setTimeout(() => setDone(false), 1500)
  }
  return <Button variant="outline" onClick={copy}>{done ? '복사됨' : '번호 복사'}</Button>
}

// 공지 카드. 공지 본문에 적힌 고양 번호 줄은 그대로 옮기고 그 번호로 바로 걸게 한다.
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
            <p className="min-w-0 text-sm"><span className="text-muted-foreground">공지 속 문의 </span>{a.text}</p>
            <Button variant="outline" size="sm" asChild><a href={`tel:${a.dial}`} aria-label={`${a.text} 전화 걸기`}>전화</a></Button>
          </div>
        ))}
      </Card>
    ))}
  </section>
)

const Composer = () => (
  <ComposerPrimitive.Root className="moru-center mx-auto w-full max-w-2xl px-4">
    <div className="flex items-end gap-2 rounded-2xl border bg-background p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring/40">
      <ComposerPrimitive.Input aria-label="질문 입력" placeholder="예: 휴학 신청은 어디에 물어봐요?" rows={1}
        className="max-h-32 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-base outline-none" />
      <ComposerPrimitive.Send asChild><Button className="rounded-xl">보내기</Button></ComposerPrimitive.Send>
    </div>
  </ComposerPrimitive.Root>
)
