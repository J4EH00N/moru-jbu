import { createContext, useContext, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { useAuiState } from '@assistant-ui/react'
import { Bell, BellRing, Bookmark, CalendarDays, Check, LoaderCircle, ChevronLeft, CirclePlay, LogOut, PanelLeftClose, PanelLeftOpen, UserRound, X } from 'lucide-react'
import { policyVersion, daysLeft, groups, type Dashboard, type Group, type Subscription } from './alerts.ts'
import type { Source } from '../types.ts'
import { Button } from '@/components/ui/button'
import { ChatHistory } from '../history/ChatHistory.tsx'
import { PrivacyNotice, Groups, SchoolProfile } from './AccountPanels.tsx'
import { ThemeMenu } from '../ThemeMenu.tsx'
import { useMobileSheet } from './useMobileSheet.ts'
import { useDemo } from './useDemo.ts'
import { InboxEmpty, InboxSections, type InboxTab } from './InboxSections.tsx'
import { schoolDomain, isSchoolSession } from './schoolAccount.ts'
import { AccountError, accountMessage, getConnection, resetConnection, type Connection } from './connection.ts'
import { GoogleIcon } from './SocialLogin.tsx'
import './alerts.css'
import '../mobile.css'

type Target = Pick<Source, 'url' | 'title' | 'dates'> & { group: Group; subscribe?: boolean }
type Preferences = {group: Group; watching: boolean}
type AccountChange = {action:string; [field: string]:unknown}
type Panel = 'withdraw' | 'login' | 'profile' | 'inbox'
const empty: Dashboard = { subscriptions: [], alerts: [], recommendations: [] }
const Center = createContext<{
  data: Dashboard
  open: (target?: Target, panel?: Panel) => void
  reconnect?: () => void
  token: string
  thread: number
  demo: ReturnType<typeof useDemo>['demo']
  endDemo: () => void
} | null>(null)
const pendingKey = 'moru-pending-notice'
const retryDelays = [2000, 5000, 15000]

async function request(token: string, body?: AccountChange): Promise<Dashboard> {
  const result = await fetch('/api/alerts', {
    method: body ? 'POST' : 'GET',
    signal: body ? undefined : AbortSignal.timeout(12000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  if (result.status === 401) throw new AccountError('로그인 시간이 지났어요. 다시 로그인해 주세요.')
  if (result.status === 400 && body?.action==='profile') {
    throw new AccountError('학교 정보를 저장하지 못했어요. 캠퍼스와 입력한 내용을 확인해 주세요.')
  }
  if (result.status === 400 && body?.action==='save') {
    throw new AccountError('공지를 저장하지 못했어요. 공지를 다시 검색해 주세요.')
  }
  if (result.status === 429) throw new AccountError('요청이 많아요. 1분 뒤 다시 시도해 주세요.')
  if (!result.ok) throw new AccountError(body ? '변경 사항을 저장하지 못했어요. 다시 시도해 주세요.' : '알림을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.')
  const data = await result.json()
  if (!data?.user || !Array.isArray(data.alerts) || !Array.isArray(data.subscriptions) || !Array.isArray(data.recommendations)) throw Error()
  return data
}

export function useChatAccount() {
  const ctx = useContext(Center)
  return {user:ctx?.data.user, historyToken:ctx?.data.user?.historyEnabled ? ctx.token : undefined,
    recordDemo:ctx?.demo?.record, thread:ctx?.thread ?? 0}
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
  const demo = ctx?.demo
  const showMenu = !!(demo || ctx?.token)
  const enabled = demo?.historyEnabled ?? !!ctx?.data.user?.historyEnabled
  const shown = expanded?.open ?? (wide && enabled)
  const PanelIcon = shown ? PanelLeftClose : PanelLeftOpen
  return <>
    <nav className="moru-account" aria-label="계정 및 화면 설정">
      {showMenu && <button ref={trigger} className="moru-history" aria-label="대화 기록" aria-expanded={shown}
          aria-controls="moru-history" title={shown ? '대화 기록 접기' : '대화 기록 펼치기'}
          onClick={event => setExpanded({open: !shown, slide: event.detail > 0})}>
          <PanelIcon size={20} aria-hidden />
        </button>}
      {ctx && (ctx.reconnect
        ? <>
          <button onClick={ctx.reconnect}>로그인 다시 연결</button>
          <button className="moru-join" onClick={()=>ctx.open(undefined,'login')}>심사용 체험</button>
        </>
        : showMenu ? <>
        <button onClick={()=>ctx.open()}><Bell size={17}/>내 알림
          {unread > 0 && <span className="moru-count"><span key={unread}>{unread}</span></span>}
        </button>
        {ctx.data.operator && ctx.data.refreshWarning && ctx.data.user?.configured &&
          <a className="moru-refresh-warning" href="/admin" aria-label="학교 공지 확인하기" title="학교 공지 확인하기">!</a>}
        {demo
          ? <button className="moru-me moru-demo-exit" onClick={ctx.endDemo}><LogOut size={16}/>체험 종료</button>
          : <button className="moru-me" onClick={()=>ctx.open(undefined,'profile')}><UserRound size={17}/>내 프로필</button>}
      </> : <button className="moru-join" onClick={()=>ctx.open(undefined,'login')}>로그인</button>)}
      <ThemeMenu />
    </nav>
    {showMenu && <aside id="moru-history" className="moru-history-panel" aria-label="대화 기록"
      inert={!shown} data-slide={expanded?.slide || undefined}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          setExpanded({open: false, slide: false})
          trigger.current?.focus()
        }
      }}>
      <div className="moru-history-content">
        <ChatHistory token={ctx.token} localItems={demo?.history} visible={shown} enabled={enabled}
          settings={demo ? demo.toggleHistory : () => ctx.open(undefined, 'profile')}
          remove={async id => demo ? demo.removeHistory(id) : request(ctx.token, {action:'deleteHistory', ...(id === 'all' ? {all:true} : {id})})} />
      </div>
    </aside>}
    {showMenu && shown && <button className="moru-history-dismiss" aria-label="기록 접기" tabIndex={-1}
      onClick={() => setExpanded({open: false, slide: true})} />}
  </>
}

export function WatchNotice({source, group}: {source: Source; group: Group}) {
  const ctx = useContext(Center)
  if (!ctx || ctx.reconnect || !source.board?.endsWith('공지')) return null
  const saved = (ctx.demo ?? ctx.data).subscriptions.find(x => x.url === source.url)
  const Icon = saved ? saved.watching ? BellRing : Bookmark : Bell
  return <button className="moru-watch" onClick={() => ctx.open({url:source.url, title:source.title, dates:source.dates, group, subscribe:!saved})}>
    <Icon size={15} aria-hidden="true" />{saved ? saved.watching ? '알림 받는 중' : '저장한 공지' : '변경되면 알려줘'}
  </button>
}

export function AlertCenter({ children }: {children: ReactNode}) {
  const [service, setService] = useState<Connection | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [connectionFailed, setConnectionFailed] = useState(false)
  const [token, setToken] = useState('')
  const { demo, start, stop: stopDemo } = useDemo()
  const inDemo = !!demo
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
  const dialog = useRef<HTMLDialogElement>(null)
  const sheet = useMobileSheet(dialog, busy)
  const [tab, setTab] = useState<InboxTab>('news')
  const [justSaved, setJustSaved] = useState('')
  const serial = useRef(0)
  const who = useRef('')

  function startDemo() {
    if (token || busy) return
    try { sessionStorage.removeItem(pendingKey) } catch { /* 저장소가 차단돼도 체험에는 필요 없다. */ }
    setError('')
    setTip('')
    setPanel('inbox')
    start()
    if (!target) dialog.current?.close()
  }

  function endDemo() {
    stopDemo()
    setThread(n => n + 1)
    setTarget(undefined)
    setTip('')
    setJustSaved('')
    dialog.current?.close()
  }

  // 다른 탭에서 학교 계정으로 로그인해도 체험 내용은 이어지지 않는다.
  const onSignedIn = useEffectEvent(() => {
    if (inDemo) endDemo()
  })

  function open(next?: Target, page: Panel = 'inbox') {
    if (loadError) refreshDashboard.current()
    if (!dialog.current?.open) setTab('news')
    setJustSaved('')
    setError('')
    setTip('')
    setTarget(next)
    setPanel(page)
    setShowAll(false)
    if (!dialog.current?.open) dialog.current?.showModal()
  }

  function reconnect() {
    setConnectionFailed(false)
    setAttempt(n => n + 1)
  }
  useEffect(() => {
    if (!connectionFailed || inDemo) return
    const delay = retryDelays[attempt]
    const timer = delay && window.setTimeout(reconnect, delay)
    window.addEventListener('online', reconnect)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('online', reconnect)
    }
  }, [connectionFailed, attempt, inDemo])

  useEffect(() => {
    let closed = false
    let stop: (() => void) | undefined
    getConnection().then(result => {
      if (closed) return
      setService(result)
      if (sessionStorage.getItem(pendingKey) && /[?#&]error=/.test(location.href)) {
        sessionStorage.removeItem(pendingKey)
        history.replaceState(null, '', location.pathname)
        open(undefined,'login')
        setError('로그인이 완료되지 않았어요. 학교 Google 계정을 선택해 주세요.')
      }
      const { data: {subscription} } = result.client.auth.onAuthStateChange((event, session) => {
        if (closed) return
        if (session && !isSchoolSession(session.user, session.access_token)) {
          sessionStorage.removeItem(pendingKey)
          open(undefined,'login')
          setError('중부대학교 Google 계정으로 다시 로그인해 주세요.')
          setTimeout(() => void result.client.auth.signOut({scope:'local'}), 0)
          session = null
        }
        const id = session?.user.id ?? ''
        if (id) onSignedIn()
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
        if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
          const stored = sessionStorage.getItem(pendingKey)
          if (session && stored) {
            sessionStorage.removeItem(pendingKey)
            const next = JSON.parse(stored)
            open(next ?? undefined, next ? 'inbox' : 'login')
          }
        }
      })
      stop = () => subscription.unsubscribe()
    }).catch(() => {
      if (closed) return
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
          setLoadError(accountMessage(err,'내 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'))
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
  const profile = user && panel !== 'withdraw' && (!user.configured || panel === 'profile')
  useEffect(()=>{
    if (!user || prompted.current) return
    prompted.current = true
    if (!user.configured) {
      setTip('')
      setError('')
      if (!dialog.current?.open) open(undefined,'profile')
    } else if (!target && panel==='login') {
      dialog.current?.close()
    }
  },[user,panel,target])
  useEffect(()=>{dialog.current?.scrollTo(0,0)},[panel,!!profile,!!target,!!user,inDemo])
  const saved = (demo?.subscriptions ?? subscriptions).find(s => s.url === target?.url)
  const savedItems = demo?.subscriptions ?? (sheet.mobile && justSaved
    ? subscriptions.toSorted((a,b) => Number(b.url === justSaved) - Number(a.url === justSaved))
    : subscriptions)
  const run = async (task: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    setTip('')
    try { await task() } catch (err) {
      setError(accountMessage(err,'요청 결과를 확인하지 못했어요. 새로고침한 뒤 확인해 주세요.'))
    } finally { setBusy(false) }
  }
  const update = (body: AccountChange, done?: () => void) => run(async () => {
    const id = ++serial.current
    const next = await request(token, body)
    if (id === serial.current) {
      serial.current++
      setLoadError('')
      setData(next)
      done?.()
    }
  })

  const login = () => run(async () => {
    sessionStorage.setItem(pendingKey, JSON.stringify(target ?? null))
    try {
      const {error} = await service!.client.auth.signInWithOAuth({
        provider:'google', options:{redirectTo:location.origin, queryParams:{hd:schoolDomain, prompt:'select_account'}},
      })
      if (error) throw error
    } catch {
      sessionStorage.removeItem(pendingKey)
      throw new AccountError('Google 로그인에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.')
    }
  })
  const signOut = () => run(async () => {
    const {error} = await service!.client.auth.signOut({scope:'local'})
    if (error) throw new AccountError('로그아웃하지 못했어요. 잠시 후 다시 시도해 주세요.')
    sessionStorage.removeItem(pendingKey)
    dialog.current?.close()
  })

  const withdraw = () => run(async () => {
    const result = await fetch('/api/alerts/account', {
      method:'DELETE', headers:{Authorization:'Bearer ' + token, 'X-Moru-Confirm':'delete-account'},
      signal:AbortSignal.timeout(15000),
    })
    if (result.status === 409 || result.status === 401)
      throw new AccountError('로그인 상태를 확인할 수 없어요. 다시 로그인해 주세요.')
    if (!result.ok || (await result.json()).deleted !== true) throw new AccountError('탈퇴하지 못했어요. 잠시 후 다시 시도해 주세요.')
    sessionStorage.removeItem(pendingKey)
    const {error} = await service!.client.auth.signOut({scope:'local'})
    if (error) {
      setToken('')
      setData(empty)
      setThread(n=>n+1)
    }
    setPanel('login')
    setTip(error ? '탈퇴가 완료됐어요. 새로고침해 로그인 상태를 확인해 주세요.' : '회원 탈퇴가 완료됐어요.')
  })

  function saveNotice(notice: Target, values: Preferences) {
    const done = () => {
      setTarget(undefined)
      setTab('saved')
      setJustSaved(notice.url)
      setTip(demo ? '이 화면에 공지를 저장했어요.' : values.watching ? '공지를 저장했어요. 변경 소식은 ‘내 알림’에서 볼 수 있어요.' : '알림 없이 공지만 저장했어요.')
    }
    if (demo) { demo.save(notice, values); done() }
    else void update({action:'save',url:notice.url,...values},done)
  }

  // 비회원이 선택한 공지도 로그인과 최초 프로필 저장이 끝나면 한 번만 구독한다.
  const started = useRef<Target | undefined>(undefined)
  const subscribe = useEffectEvent((notice: Target) => {
    if (saved) {
      setTarget(undefined)
      setTab('saved')
      return
    }
    saveNotice(notice, {group:notice.group || user?.group || '', watching:true})
  })
  useEffect(() => {
    if (!target?.subscribe || started.current === target || busy || (!inDemo && (!user?.configured || loadError))) return
    started.current = target
    subscribe(target)
  }, [target, busy, inDemo, user?.configured, loadError])

  const mobileInbox = sheet.mobile && user && panel === 'inbox' && !profile && !target
  const preview = demo?.subscriptions.find(sub => sub.watching)
  const savedList = <>
    {!mobileInbox && <h3>저장한 공지와 마감일</h3>}
    {!savedItems.length && <InboxEmpty mobile={!!mobileInbox} tab="saved">채팅 답변에서 ‘변경되면 알려줘’를 누르면 공지를 저장할 수 있어요.</InboxEmpty>}
    {savedItems.map(sub => {
      return <button key={sub.id} className="moru-item" data-saved={sub.url === justSaved || undefined} onClick={()=>open({...sub,group:sub.groupName})}>
        <span className="moru-fresh">{sub.url === justSaved && <Check className="moru-done" size={15} aria-hidden />}{sub.watching ? '알림 켜짐':'알림 꺼짐'}{sub.groupName && ' · '+sub.groupName}</span>
        <strong>{sub.title}</strong>
        <SavedDeadline sub={sub}/>
      </button>
    })}
    {!demo && !!savedItems.length && <p className="moru-muted">마감 시각과 신청 조건은 학교 원문을 확인하세요.</p>}
  </>
  const title = !token && !demo ? '모루 시작하기' :
    panel === 'withdraw' ? '회원 탈퇴' : profile ? (user.configured ? '내 프로필' : '내 학교 정보') : target ? '공지 알림 설정' : '내 알림'
  return <Center.Provider value={service || connectionFailed || demo
    ? {data,open,token,thread,demo,endDemo,reconnect:connectionFailed && !demo ? reconnect : undefined} : null}>
    {children}
    <dialog ref={dialog} className="moru-panel" aria-labelledby="moru-heading"
      onClose={e => {
        // 닫기 이벤트보다 다음 패널이 먼저 열릴 수 있다.
        if (e.currentTarget.open) return
        sheet.reset()
        setTarget(undefined)
        setPanel('inbox')
        e.currentTarget.querySelector('form')?.reset()
      }}
      onClick={e => { if (e.target === e.currentTarget) sheet.dismiss(e.detail) }}>
      <div className="moru-panel-content">
        <div className="moru-head" {...sheet.handle}>
          {(demo || user?.configured) && target && !busy &&
            <button aria-label="내 알림으로" onClick={() => open()}><ChevronLeft size={20}/></button>}
          <h2 id="moru-heading">{title}</h2>
          {demo && <span className="moru-demo-tag">심사용 체험</span>}
          <button aria-label="닫기" onClick={e => sheet.dismiss(e.detail)}><X size={20}/></button>
        </div>
        {tip && !mobileInbox && <p className={demo ? 'sr-only' : 'moru-tip'} role="status">{tip}</p>}
        {token && loadError && <div className="moru-row moru-error" role="alert">
          <span>{loadError}</span>
          <button type="button" onClick={() => refreshDashboard.current()}>다시 시도</button>
        </div>}
        {error && !profile && <p className="moru-error" role="alert">{error}</p>}
        {!token && !demo ? <>
          {target && <p className="moru-selected">{target.title}</p>}
          <p className="moru-muted">중부대학교 계정(@{schoolDomain})으로 로그인하고<br/>
            {target ? '이 공지의 변경 소식을 받아보세요.' : '나에게 필요한 학교 소식을 받아보세요.'}
          </p>
          <PrivacyNotice/>
          {service?.google ? <Button type="button" variant="outline" className="moru-google" aria-busy={busy} disabled={busy} onClick={login}>
            {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : <GoogleIcon />}학교 Google 계정으로 계속하기
          </Button> : <button className="moru-link" onClick={() => {resetConnection(); reconnect()}}>Google 로그인 다시 연결</button>}
          <div className="moru-demo-start">
            <Button type="button" variant="outline" disabled={busy} onClick={startDemo} aria-describedby="demo-description">
              <CirclePlay aria-hidden />심사용으로 체험하기
            </Button>
            <p id="demo-description" className="moru-muted">학교 계정 없이 알림을 미리 볼 수 있어요. 새로고침하거나 체험을 끝내면 저장한 공지와 대화 기록이 사라져요.</p>
          </div>
          <button type="button" className="moru-guest" disabled={busy} onClick={e => {
            sessionStorage.removeItem(pendingKey)
            sheet.dismiss(e.detail)
          }}>로그인 없이 이용하기</button>
        </> : !user && !demo ? <div className="moru-row">
          {!loadError && <span role="status" className="moru-skeleton"><span className="sr-only">알림을 불러오고 있어요.</span></span>}
          <button onClick={signOut}>로그아웃</button>
        </div> : user && panel === 'withdraw' ? <div className="moru-form">
          <strong>{user.name}</strong>
          <p>모루 프로필, 대화 기록, 저장한 공지와 알림이 모두 삭제돼요. 다시 가입해도 복구할 수 없어요.</p>
          <p className="moru-muted">학교 Google 계정과 익명으로 남긴 의견은 그대로 남아요.</p>
          <Button type="button" variant="outline" disabled={busy} onClick={()=>open(undefined,'profile')}>취소</Button>
          <Button type="button" className="moru-logout" disabled={busy} onClick={withdraw}>
            {busy ? '탈퇴 처리 중…' : '모루 계정 영구 삭제'}
          </Button>
        </div> : user && profile ? <SchoolProfile operator={data.operator}
          submitLabel={user.configured ? '변경 사항 저장' : target ? '저장하고 알림 받기' : '저장하고 내 알림 보기'}
          withdraw={()=>open(undefined,'withdraw')} user={user} busy={busy} error={error} signOut={signOut} save={values =>
          update({action:'profile',...values,policyVersion}, () => {
            setPanel('inbox')
            if (user.configured) dialog.current?.close()
          })} />
        : target?.subscribe ? error
          ? <Button onClick={()=>open({...target})}>다시 시도</Button>
          : !loadError && <p role="status" className="moru-row"><LoaderCircle size={16} className="animate-spin" aria-hidden/>공지를 저장하고 있어요.</p>
        : target ? <SubscriptionForm key={target.url} target={target} saved={saved} busy={busy} group={user?.group ?? ''} demo={inDemo}
          save={values => saveNotice(target,values)}
          remove={() => {
            const done = () => {setTarget(undefined);setTab('saved');setTip('저장한 공지와 관련 알림을 지웠어요.')}
            if (demo) { demo.remove(target.url); done() }
            else void update({action:'remove',id:saved?.id},done)
          }} />
        : demo ? <>
          {preview && <div className="moru-demo-preview">
            <h3><BellRing size={16} aria-hidden/>알림 예시</h3>
            <strong>{preview.title}</strong>
            <p>{preview.pending ? (preview.groupName ? preview.groupName + ' ' : '') + '신청 일정이 발표되면' : '이 공지가 바뀌면'} 여기에 알려드려요.</p>
            <a className="moru-link" href={preview.url} target="_blank" rel="noreferrer">공지 원문 보기</a>
          </div>}
          {savedList}
          <p className="moru-muted">실제 알림은 오지 않아요. 새로고침하거나 체험을 끝내면 기록이 사라져요.</p>
        </> : user && <InboxSections mobile={sheet.mobile} tab={tab} tip={tip} change={next => { setTab(next); setTip(''); setJustSaved('') }}
          news={<>
          <div className="moru-row"><h3>새 소식</h3>
            {alerts.some(item=>!item.seen) && <button disabled={busy} onClick={()=>update({action:'read'})}>모두 읽음으로 표시</button>}
          </div>
          {!alerts.length && <InboxEmpty mobile={sheet.mobile} tab="news">알림을 켠 공지가 바뀌거나 마감일이 다가오면 알려드려요.</InboxEmpty>}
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
          </>} saved={savedList} />}
      </div>
    </dialog>
  </Center.Provider>
}

function SavedDeadline({sub}: {sub: Subscription}) {
  if (sub.deadline) {
    const left = daysLeft(sub.deadline)
    return <small><CalendarDays size={14}/>신청 마감 {sub.deadline} · {left===0?'오늘 마감':left<0?'마감됨':'D-'+left}</small>
  }
  if (sub.pending) return <small>신청 일정은 추후 공지</small>
  if (!sub.groupName && sub.dates) {
    const periods = new Map<string, string[]>()
    for (const group of groups) {
      const day = sub.dates[group]
      if (day === undefined || day === '') continue
      const label = day ? day + ' 마감' : '추후 공지'
      periods.set(label, [...(periods.get(label) ?? []), group])
    }
    if (periods.size) return <>
      {[...periods].map(([label, names]) => <small key={label}>{names.join('·')} {label}</small>)}
      {sub.watching && <small>재학 상태를 선택하면 내 일정에 맞춰 알려드려요.</small>}
    </>
  }
  return <small>{sub.watching ? '마감일 미확인 · 공지 변경만 알림' : '마감일 미확인'}</small>
}

function SubscriptionForm({target, saved, group, busy, demo, save, remove}: {
  target: Target; saved?: Subscription; group: Group; busy: boolean; demo: boolean
  save: (values:Preferences)=>void; remove:()=>void
}) {
  const [confirm,setConfirm] = useState(false)
  const [watching,setWatching] = useState(saved?.watching ?? true)
  return <form className="moru-form" onSubmit={e=>{
    e.preventDefault()
    setConfirm(false)
    const fields = new FormData(e.currentTarget)
    save({group:fields.get('group') as Group, watching})
  }}>
    <p className="moru-selected">{target.title}</p>
    {saved && <a href={saved.latestUrl} className="moru-link" target="_blank" rel="noreferrer">최근 공지 원문 보기</a>}
    <label className="moru-choice"><input type="checkbox" checked={watching} onChange={e=>setWatching(e.target.checked)}/>공지 변경과 관련 소식 받기</label>
    <Groups label="나의 재학 상태 (선택)" value={saved?.groupName ?? (target.group || group)}/>
    <p className="moru-muted">재학 상태에 맞는 신청 마감일이 공지에 있으면 모루가 찾아서 표시해요.</p>
    <Button type="submit" disabled={busy} aria-busy={busy && !confirm}>
      {busy && !confirm ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <Bookmark size={16} aria-hidden />}
      {watching ? demo ? '저장하고 알림 미리보기' : '저장하고 알림 받기' : '알림 없이 저장'}</Button>
    {saved && <button type="button" disabled={busy} className="moru-link" onClick={()=>confirm?remove():setConfirm(true)}>
      {confirm?'공지와 관련 알림 함께 삭제':'저장한 공지 삭제'}
    </button>}
  </form>
}
