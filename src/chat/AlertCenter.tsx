import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useAuiState } from '@assistant-ui/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Bell, BellRing, Bookmark, CalendarDays, Check, ChevronLeft, PanelLeftClose, PanelLeftOpen, UserRound, X } from 'lucide-react'
import { daysLeft, type Dashboard, type Group, type Subscription } from './alerts.ts'
import type { Source } from './types.ts'
import { Button } from '@/components/ui/button'
import { ChatHistory } from './ChatHistory.tsx'
import { Groups, SchoolProfile } from './AccountPanels.tsx'
import { ThemeMenu } from './ThemeMenu.tsx'
import { useMobileSheet } from './useMobileSheet.ts'
import { InboxEmpty, InboxSections, type InboxTab } from './InboxSections.tsx'
import { emailError, SignupConfirmation, type Confirmation } from './SignupCode.tsx'
import './alerts.css'
import './mobile.css'

type Target = Pick<Source, 'url' | 'title'> & { group: Group }
type Connection = { client: SupabaseClient; google: boolean; emailMode: 'link' | 'team-link' | 'code' }
type Panel = 'login' | 'register' | 'verify' | 'profile' | 'inbox'
const empty: Dashboard = { subscriptions: [], alerts: [], recommendations: [] }
const Center = createContext<{
  data: Dashboard
  open: (target?: Target, panel?: Panel) => void
  reconnect?: () => void
  token: string
  thread: number
} | null>(null)
const pendingKey = 'moru-pending-notice'
let connection: Promise<Connection> | undefined
const retryDelays = [2000, 5000, 15000]

async function connect() {
  const response = await fetch('/api/alerts/config', {signal: AbortSignal.timeout(10000)})
  if (!response.ok) throw Error('로그인 설정을 불러오지 못했어요.')
  const {url, key, google, emailMode} = await response.json()
  const {createClient} = await import('@supabase/supabase-js')
  return {client: createClient(url, key, { auth: { flowType: 'pkce' } }), google, emailMode}
}

async function request(token: string, body?: object): Promise<Dashboard> {
  const result = await fetch('/api/alerts', {
    method: body ? 'POST' : 'GET',
    signal: body ? undefined : AbortSignal.timeout(12000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  if (result.status === 401) throw Error('로그인 시간이 지났어요. 다시 로그인해 주세요.')
  if (result.status === 400) throw Error('공지와 입력한 항목을 다시 확인해 주세요.')
  if (!result.ok) throw Error(body ? '변경 사항을 저장하지 못했어요. 다시 시도해 주세요.' : '알림을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.')
  return result.json()
}

export function useChatAccount() {
  const ctx = useContext(Center)
  return {user:ctx?.data.user, historyToken:ctx?.data.user?.historyEnabled ? ctx.token : undefined, thread:ctx?.thread ?? 0}
}

export function AccountMenu() {
  const ctx = useContext(Center)
  const unread = ctx?.data.alerts.filter(a => !a.seen).length ?? 0
  const trigger = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState<{open: boolean; slide: boolean}>()
  const running = useAuiState(s => s.thread.isRunning)
  useEffect(() => {
    // 실제로 전송된 경우에만 본문을 가리는 기록을 접는다.
    if (running && matchMedia('(width < 640px)').matches) {
      setExpanded(current => current?.open ? {open: false, slide: true} : current)
    }
  }, [running])
  const [desktop] = useState(() => matchMedia('(min-width: 1200px) and (min-height: 500px)'))
  const [wide, setWide] = useState(desktop.matches)
  useEffect(() => {
    const resize = () => {
      setWide(desktop.matches)
      setExpanded(undefined)
    }
    desktop.addEventListener('change', resize)
    return () => desktop.removeEventListener('change', resize)
  }, [desktop])
  const enabled = !!ctx?.data.user?.historyEnabled
  const shown = expanded?.open ?? (wide && enabled)
  const PanelIcon = shown ? PanelLeftClose : PanelLeftOpen
  return <>
    <nav className="moru-account" aria-label="계정 및 화면 설정">
      {ctx?.token && <button ref={trigger} className="moru-history" aria-label="대화 기록" aria-expanded={shown}
          aria-controls="moru-history" title={shown ? '대화 기록 접기' : '대화 기록 펼치기'}
          onClick={event => setExpanded({open: !shown, slide: event.detail > 0})}>
          <PanelIcon size={20} aria-hidden />
        </button>}
      {ctx && (ctx.reconnect
        ? <button onClick={ctx.reconnect}>로그인 연결 실패 · 다시 시도</button>
        : ctx.token ? <>
        <button onClick={()=>ctx.open()}><Bell size={17}/>내 알림
          {unread > 0 && <span className="moru-count">{unread}</span>}
        </button>
        <button className="moru-me" onClick={()=>ctx.open(undefined,'profile')}><UserRound size={17}/>내 프로필</button>
      </> : <>
        <button onClick={()=>ctx.open(undefined,'login')}>로그인</button>
        <button className="moru-join" onClick={()=>ctx.open(undefined,'register')}>회원가입</button>
      </>)}
      <ThemeMenu />
    </nav>
    {ctx?.token && <aside id="moru-history" className="moru-history-panel" aria-label="대화 기록"
      inert={!shown} data-slide={expanded?.slide || undefined}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          setExpanded({open: false, slide: false})
          trigger.current?.focus()
        }
      }}>
      <div className="moru-history-content">
        <ChatHistory token={ctx.token} visible={shown} enabled={enabled} settings={() => ctx.open(undefined, 'profile')}
          remove={id => request(ctx.token, {action:'deleteHistory', ...(id === 'all' ? {all:true} : {id})})} />
      </div>
    </aside>}
    {ctx?.token && shown && <button className="moru-history-dismiss" aria-label="기록 접기" tabIndex={-1}
      onClick={() => setExpanded({open: false, slide: true})} />}
  </>
}

export function WatchNotice({source, group}: {source: Source; group: Group}) {
  const ctx = useContext(Center)
  if (!ctx || ctx.reconnect || !source.board?.endsWith('공지')) return null
  const saved = ctx.data.subscriptions.find(x => x.url === source.url)
  const Icon = saved ? saved.watching ? BellRing : Bookmark : Bell
  return <button className="moru-watch" onClick={() => ctx.open({url:source.url, title:source.title, group})}>
    <Icon size={15} aria-hidden="true" />{saved ? saved.watching ? '알림 받는 중' : '저장한 공지' : '변경되면 알려줘'}
  </button>
}

export function AlertCenter({ children }: {children: ReactNode}) {
  const [service, setService] = useState<Connection | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [connectionFailed, setConnectionFailed] = useState(false)
  const [token, setToken] = useState('')
  const [data, setData] = useState(empty)
  const [panel, setPanel] = useState<Panel>('inbox')
  const [showAll, setShowAll] = useState(false)
  const [thread, setThread] = useState(0)
  const prompted = useRef(false)
  const [target, setTarget] = useState<Target>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const refreshDashboard = useRef<() => void>(() => {})
  const [tip, setTip] = useState('')
  const [pending, setPending] = useState<Confirmation>()
  const register = panel === 'register'
  const useCode = service?.emailMode === 'code'
  const dialog = useRef<HTMLDialogElement>(null)
  const sheet = useMobileSheet(dialog, busy)
  const [tab, setTab] = useState<InboxTab>('news')
  const [justSaved, setJustSaved] = useState('')
  const serial = useRef(0)
  const who = useRef('')

  function open(next?: Target, page: Panel = 'inbox') {
    if (loadError) refreshDashboard.current()
    if (!dialog.current?.open) setTab('news')
    setJustSaved('')
    setError('')
    setTip('')
    setTarget(next)
    setPanel(page==='register' && pending ? 'verify' : page)
    setShowAll(false)
    if (!dialog.current?.open) dialog.current?.showModal()
  }

  function reconnect() {
    setConnectionFailed(false)
    setAttempt(n => n + 1)
  }
  useEffect(() => {
    if (!connectionFailed) return
    const delay = retryDelays[attempt]
    const timer = delay && window.setTimeout(reconnect, delay)
    window.addEventListener('online', reconnect)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('online', reconnect)
    }
  }, [connectionFailed, attempt])

  useEffect(() => {
    let closed = false
    let stop: (() => void) | undefined
    connection ??= connect()
    connection.then(result => {
      if (closed) return
      setService(result)
      const { data: {subscription} } = result.client.auth.onAuthStateChange((event, session) => {
        if (closed) return
        const id = session?.user.id ?? ''
        if (who.current !== id) {
          serial.current++
          setData(empty)
          setLoadError('')
          prompted.current = false
          if (who.current) {
            setThread(n=>n+1)
            setPanel('inbox')
            setTarget(undefined)
          }
          who.current = id
        }
        setToken(session?.access_token ?? '')
        if (session) setPending(undefined)
        if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
          const stored = sessionStorage.getItem(pendingKey)
          if (session && stored) {
            sessionStorage.removeItem(pendingKey)
            const next = JSON.parse(stored)
            open(next ?? undefined)
          }
        }
      })
      stop = () => subscription.unsubscribe()
    }).catch(() => {
      if (closed) return
      connection = undefined
      setConnectionFailed(true)
    })
    return () => { closed = true; stop?.() }
  }, [attempt])

  useEffect(() => {
    if (!token) return
    let polling = false
    const refresh = async () => {
      if (polling || document.hidden) return
      const id = serial.current
      polling = true
      setLoadError('')
      try {
        const next = await request(token)
        if (id === serial.current) setData(next)
      } catch (err) {
        if (id === serial.current) {
          setLoadError(err instanceof TypeError || err instanceof DOMException
            ? '연결을 확인하고 다시 시도해 주세요.' : (err as Error).message)
        }
      } finally { polling = false }
    }
    refreshDashboard.current = refresh
    void refresh()
    const timer = setInterval(refresh, 60000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    return () => {
      serial.current++
      refreshDashboard.current = () => {}
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [token])

  const { user, subscriptions, alerts, recommendations } = data
  const profile = user && (!user.configured || panel === 'profile')
  useEffect(()=>{
    if (!user || prompted.current) return
    prompted.current = true
    if (!user.configured) {
      setTip('')
      setError('')
      if (!dialog.current?.open) open(undefined,'profile')
    } else if (!target && (panel==='login' || panel==='register' || panel==='verify')) {
      dialog.current?.close()
    }
  },[user,panel,target])
  useEffect(()=>{dialog.current?.scrollTo(0,0)},[panel,!!profile,!!target,!!user])
  const saved = subscriptions.find(s => s.url === target?.url)
  const savedItems = sheet.mobile && justSaved
    ? subscriptions.toSorted((a,b) => Number(b.url === justSaved) - Number(a.url === justSaved))
    : subscriptions
  const run = async (task: () => Promise<void>) => {
    setBusy(true)
    setError('')
    setTip('')
    try { await task() } catch (err) {
      setError(err instanceof TypeError ? '연결을 확인하고 다시 시도해 주세요.' : (err as Error).message)
    } finally { setBusy(false) }
  }
  const update = (body: object, done?: () => void) => run(async () => {
    const id = ++serial.current
    const next = await request(token, body)
    if (id === serial.current) {
      serial.current++
      setLoadError('')
      setData(next)
      done?.()
    }
  })

  const login = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const credentials = {email: String(fields.get('email')).trim(), password: String(fields.get('password'))}
    void run(async () => {
      if (register && credentials.password !== fields.get('confirmPassword')) throw Error('비밀번호가 서로 달라요. 다시 확인해 주세요.')
      const auth = service!.client.auth
      const {data, error} = register
        ? await auth.signUp({...credentials, options:useCode ? undefined : {emailRedirectTo:location.origin}})
        : await auth.signInWithPassword(credentials)
      if (error?.code === 'email_not_confirmed' || (!error && register && !data.session)) {
        const sentAt = register ? Date.now() : pending?.email === credentials.email ? pending.sentAt : null
        if (!useCode && target) sessionStorage.setItem(pendingKey,JSON.stringify(target))
        setPending({email:credentials.email,sentAt})
        setPanel('verify')
        return
      }
      if (error) throw Error(emailError(error,register
        ? '가입하지 못했어요. 이메일과 비밀번호를 확인해 주세요.' : '이메일과 비밀번호를 확인해 주세요.'))
    })
  }
  const signOut = () => run(async () => {
    const {error} = await service!.client.auth.signOut({scope:'local'})
    if (error) throw Error('로그아웃하지 못했어요.')
    sessionStorage.removeItem(pendingKey)
    dialog.current?.close()
  })

  const verifying = panel==='verify' && pending
  const mobileInbox = sheet.mobile && user && !profile && !target
  const step = !token ? (verifying ? 2 : register ? 1 : 0) : user && !user.configured ? 3 : 0
  const title = !token ? (verifying ? '이메일 인증' : register ? '회원가입' : '로그인') :
    profile ? (user.configured ? '내 프로필' : '내 학교 정보') : target ? '공지 알림 설정' : '내 알림'
  return <Center.Provider value={service || connectionFailed
    ? {data,open,token,thread,reconnect:connectionFailed ? reconnect : undefined} : null}>
    {children}
    <dialog ref={dialog} className="moru-panel" aria-labelledby="moru-heading"
      onClose={e => { sheet.reset(); setTarget(undefined); setPanel('inbox'); e.currentTarget.querySelector('form')?.reset() }}
      onClick={e => { if (e.target === e.currentTarget) sheet.dismiss(e.detail) }}>
      <div className="moru-panel-content">
        <div className="moru-head" {...sheet.handle}>
          {user && target && user.configured &&
            <button aria-label="내 알림으로" onClick={() => open()}><ChevronLeft size={20}/></button>}
          <h2 id="moru-heading">{title}</h2>
          {!!step && <span className="moru-stage">{step} / 3</span>}
          <button aria-label="닫기" onClick={e => sheet.dismiss(e.detail)}><X size={20}/></button>
        </div>
        {!!step && <div className="moru-progress" aria-hidden><i/><i className={step>=2?'complete':''}/><i className={step===3?'complete':''}/></div>}
        {tip && !mobileInbox && <p className="moru-tip" role="status">{tip}</p>}
        {token && loadError && <div className="moru-row moru-error" role="alert">
          <span>{loadError}</span>
          <button type="button" onClick={() => refreshDashboard.current()}>다시 시도</button>
        </div>}
        {error && !profile && <p className="moru-error" role="alert">{error}</p>}
        {!token && verifying && service ? <SignupConfirmation client={service.client} byCode={useCode} pending={verifying} busy={busy} run={run}
          changeEmail={()=>{sessionStorage.removeItem(pendingKey);setPending(undefined);open(target,'register')}}
          resent={next=>{setPending(next);setTip(useCode ? '가장 최근에 받은 인증번호를 입력해 주세요.' : '인증 메일을 다시 보냈어요.')}} />
        : !token ? <>
          <p className="moru-muted">{register ? (service?.emailMode === 'team-link'
            ? '지금은 Supabase 팀에 등록된 이메일로만 가입할 수 있어요. 메일의 인증 링크를 열어 주세요.'
            : '이메일을 인증한 뒤 학번과 관심 분야를 선택할 수 있어요.')
            : target ? '로그인하면 이 공지의 변경 소식을 받을 수 있어요.' : '저장한 공지와 내게 맞는 학교 소식을 확인하세요.'}</p>
          {target && <p className="moru-selected">{target.title}</p>}
          {service?.google && <Button variant="outline" className="w-full" disabled={busy} onClick={() => run(async () => {
            sessionStorage.setItem(pendingKey, JSON.stringify(target ?? null))
            const {error} = await service.client.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin}})
            if (error) throw Error('Google 로그인에 연결하지 못했어요.')
          })}>Google로 계속하기</Button>}
          <form onSubmit={login} key={String(register)} className="moru-form">
            <label>이메일<input name="email" type="email" autoComplete="email" placeholder="student@example.com" required /></label>
            <label>비밀번호<input name="password" type="password" autoComplete={register?'new-password':'current-password'} minLength={8} maxLength={128} placeholder="8자 이상" required /></label>
            {register && <label>비밀번호 확인<input name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={128} placeholder="같은 비밀번호를 입력하세요" required/></label>}
            <Button type="submit" disabled={busy}>{busy ? '잠시만 기다려 주세요' : register ? (useCode ? '인증번호 받기' : '인증 메일 받기') : '로그인'}</Button>
          </form>
          <button className="moru-link" disabled={busy} onClick={() => open(target,register?'login':'register')}>
            {register ? '이미 계정이 있나요? 로그인' : '처음 오셨나요? 회원가입'}
          </button>
        </> : !user ? <div className="moru-row">
          {!loadError && <span role="status">알림을 불러오고 있어요.</span>}
          <button onClick={signOut}>로그아웃</button>
        </div> : profile ? <SchoolProfile user={user} busy={busy} error={error} signOut={signOut} save={values =>
          update({action:'profile',...values}, () => {
            setPanel('inbox')
            if (user.configured) dialog.current?.close()
          })} />
        : target ? <SubscriptionForm key={target.url} target={target} saved={saved} busy={busy} group={user.group}
          save={values => update({action:'save',url:target.url,...values},()=>{
            setTarget(undefined)
            setTab('saved')
            setJustSaved(target.url)
            setTip(values.watching?'내 알림에서 변경 소식을 알려드릴게요.':'공지 원문을 저장했어요.')
          })}
          remove={() => update({action:'remove',id:saved?.id},()=>{setTarget(undefined);setTab('saved');setTip('저장한 공지와 관련 알림을 지웠어요.')})} />
        : <InboxSections mobile={sheet.mobile} tab={tab} tip={tip} change={next => { setTab(next); setTip(''); setJustSaved('') }}
          news={<>
          <div className="moru-row"><h3>새 소식</h3>
            {alerts.some(item=>!item.seen) && <button disabled={busy} onClick={()=>update({action:'read'})}>모두 읽음</button>}
          </div>
          {!alerts.length && <InboxEmpty mobile={sheet.mobile} tab="news">저장한 공지가 바뀌거나 마감이 다가오면 여기서 알려드려요.</InboxEmpty>}
          <div className="moru-feed">{alerts.map(item =>
            <a key={item.id} href={item.url} target="_blank" rel="noreferrer" className="moru-item"
              onClick={()=>{ if (!item.seen) void update({action:'read',id:item.id}) }}>
              <span className={item.seen?'moru-muted':'moru-fresh'}>{item.summary}</span>
              <strong>{item.title}</strong>
              <small>{new Date(item.created).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})} · 원문 보기</small>
            </a>)}</div>
          </>} recommendations={<>
          <div className="moru-row"><h3>맞춤 공지</h3><button onClick={()=>open(undefined,'profile')}>관심 분야 설정</button></div>
          {!recommendations.length && <InboxEmpty mobile={sheet.mobile} tab="recommendations">{user.campus || user.cohort || user.grade || user.major || user.group || user.interests.length
            ? '최근 90일 동안 학교 정보와 관심 분야에 맞는 새 공지가 없어요.'
            : '내 프로필에서 학교 정보나 관심 분야를 선택하면 관련 공지를 추천해요.'}</InboxEmpty>}
          {recommendations.slice(0,showAll ? undefined : 2).map(item=><article className="moru-item moru-recommend" key={item.url}>
            <span className="moru-fresh">{item.reasons.join(' · ')}</span>
            <a href={item.url} target="_blank" rel="noreferrer"><strong>{item.title}</strong></a>
            <div className="moru-row"><small>{item.date}</small>
              <button onClick={()=>open({...item,group:user.group})}><Bell size={14}/>알림 설정</button>
            </div>
          </article>)}
          {recommendations.length>2 && <button className="moru-link moru-more" aria-expanded={showAll} onClick={event => {
            setShowAll(!showAll)
            if (!sheet.mobile || showAll) return
            const list = event.currentTarget.parentElement
            const keyboard = event.detail === 0
            requestAnimationFrame(() => {
              const firstNew = list?.querySelectorAll('.moru-recommend')[2]
              if (keyboard) firstNew?.querySelector('a')?.focus({preventScroll:true})
              const instant = keyboard || matchMedia('(prefers-reduced-motion: reduce)').matches
              firstNew?.scrollIntoView({block:'nearest', behavior:instant ? 'instant' : 'smooth'})
            })
          }}>
            {showAll ? '추천 접기' : '맞춤 공지 '+(recommendations.length-2)+'건 더 보기'}
          </button>}
          </>} saved={<>
          {!sheet.mobile && <h3>저장한 공지와 마감일</h3>}
          {!subscriptions.length && <InboxEmpty mobile={sheet.mobile} tab="saved">답변의 공지에서 ‘변경되면 알려줘’를 눌러 보세요.</InboxEmpty>}
          {savedItems.map(sub => {
            const left = daysLeft(sub.deadline)
            return <button key={sub.id} className="moru-item" data-saved={sub.url === justSaved || undefined} onClick={()=>open({...sub,group:sub.groupName})}>
              <span className="moru-fresh">{sub.watching ? '알림 켜짐':'저장만'}{sub.groupName && ' · '+sub.groupName}</span>
              <strong>{sub.title}</strong>
              {sub.deadline && <small><CalendarDays size={14}/>{sub.deadline} · {left===0?'오늘 마감':left<0?'마감됨':'D-'+left}{sub.manual?' · 직접 지정':''}</small>}
            </button>
          })}
          {!!subscriptions.length && <p className="moru-muted">마감 시각과 신청 조건은 학교 원문을 확인하세요.</p>}
          </>} />}
      </div>
    </dialog>
  </Center.Provider>
}

function SubscriptionForm({target, saved, group, busy, save, remove}: {
  target: Target; saved?: Subscription; group: Group; busy: boolean
  save: (values:{group:Group;watching:boolean;deadline:string})=>void; remove:()=>void
}) {
  const [confirm,setConfirm] = useState(false)
  const [watching,setWatching] = useState(saved?.watching ?? true)
  return <form className="moru-form" onSubmit={e=>{
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    save({group:fields.get('group') as Group, watching, deadline:String(fields.get('deadline') ?? '')})
  }}>
    <p className="moru-selected">{target.title}</p>
    {saved && <a href={saved.latestUrl} className="moru-link" target="_blank" rel="noreferrer">최근 공지 원문 보기</a>}
    <label className="moru-choice"><input type="checkbox" checked={watching} onChange={e=>setWatching(e.target.checked)}/>변경과 후속 공지 알림 받기</label>
    <Groups label="후속 공지 대상" value={saved?.groupName ?? (target.group || group)}/>
    <label>신청 마감일 직접 지정 (선택)<input type="date" name="deadline" defaultValue={saved?.manual?saved.deadline:''}/></label>
    <p className="moru-muted">비워 두면 공지에서 확인한 신청 마감일을 사용해요. 날짜가 없는 공지도 구독할 수 있어요.</p>
    <Button disabled={busy}><Check size={16}/>{watching ? '알림 저장' : '공지 저장'}</Button>
    {saved && <button type="button" disabled={busy} className="moru-link" onClick={()=>confirm?remove():setConfirm(true)}>
      {confirm?'한 번 더 누르면 관련 알림도 삭제돼요':'저장한 공지 삭제'}
    </button>}
  </form>
}
