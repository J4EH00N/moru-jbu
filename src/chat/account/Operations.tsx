import { useEffect, useState } from 'react'
import { ArrowLeft, ChartNoAxesColumn, MessageSquareText, Newspaper, RefreshCw, ThumbsDown, ThumbsUp } from 'lucide-react'
import { AccountError, accountMessage, getConnection } from './connection.ts'
import { isSchoolSession } from './schoolAccount.ts'
import './operations.css'
import { feedbackReasons, type FeedbackReason } from '../feedback/feedback.ts'
import { Button } from '@/components/ui/button'

const states = {new:'검토 전', reviewing:'검토 중', fixed:'반영 완료', dismissed:'보류'}
type Report = {
  profiles:number; saved:number; questions:number; questionTopics:{topic:string;count:number}[]; notices:number; success:string|null
  runs:{finished_at:string; complete:boolean; boards:number; updated:number; failures:number}[]
  summary:{up:number;down:number;pending:number}
  cases:{id:number;topic:string;shared_question:string|null;reason:FeedbackReason;status:keyof typeof states;note:string;
    source_title:string|null;decision:string}[]
}
const time = (date:string)=>new Date(date).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit'})

class AccessError extends AccountError {}

const failures = {
  load: '운영 현황을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',
  refresh: '공지 확인 결과를 불러오지 못했어요. 잠시 후 새로고침해 주세요.',
  list: '의견을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.',
  review: '검토 내용을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.',
}
type Action = keyof typeof failures
type Problem = {action: Action | 'access'; message: string; id?: number}

function problem(error: unknown, action: Action, id?: number): Problem {
  if (error instanceof AccessError) return {action:'access', message:error.message}
  return {action, id, message:accountMessage(error, failures[action])}
}


async function request(token:string, body?:object, signal?:AbortSignal):Promise<Report> {
  const response = await fetch('/api/alerts/admin',{
    method:body?'POST':'GET', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:body && JSON.stringify(body), signal:signal ?? AbortSignal.timeout(150000),
  })
  if (response.ok) {
    const report: Report = await response.json()
    if (!report?.summary || !Array.isArray(report.runs) || !Array.isArray(report.cases) ||
        !Number.isFinite(report.notices)) throw Error()
    return report
  }
  if (response.status === 401) throw new AccessError('로그인 시간이 지났어요. 챗봇에서 다시 로그인해 주세요.')
  if (response.status === 403) {
    const result = await response.json().catch(()=>null)
    if (result?.code === 'profile_required') throw new AccessError('챗봇에서 개인정보 수집에 동의하고 캠퍼스를 저장해 주세요.')
    throw new AccessError('이 계정으로는 운영 현황을 볼 수 없어요. 챗봇에서 관리자 계정으로 다시 로그인해 주세요.')
  }
  if (response.status === 409) throw new AccountError('이미 학교 게시판을 확인 중이에요. 잠시 후 새로고침해 주세요.')
  if (response.status === 400) throw new AccountError('의견의 검토 상태를 확인할 수 없어요. 새로고침한 뒤 다시 시도해 주세요.')
  if (response.status === 429) throw new AccountError('요청이 많아요. 1분 뒤 다시 시도해 주세요.')
  throw Error()
}

export default function OperationsPage() {
  const [account,setAccount] = useState<{id:string;token:string} | null>()
  const [failed,setFailed] = useState(false)
  useEffect(()=>{
    let closed = false
    let stop: (()=>void) | undefined
    getConnection().then(({client})=>{
      if (closed) return
      const {data:{subscription}} = client.auth.onAuthStateChange((_,session)=>{
        if (!closed) setAccount(session && isSchoolSession(session.user, session.access_token)
          ? {id:session.user.id,token:session.access_token} : null)
      })
      stop = () => subscription.unsubscribe()
    }).catch(()=>{ if (!closed) setFailed(true) })
    return ()=>{ closed = true; stop?.() }
  },[])

  return <div className="moru-admin">
    <header>
      <div className="ops-wrap ops-row">
        <h1><img src="/moru.svg" alt="" width="28" height="28"/>운영 관리</h1>
        <a href="/"><ArrowLeft size={16} aria-hidden/>챗봇으로 돌아가기</a>
      </div>
    </header>
    <main className="ops-wrap">
      {failed ? <div className="ops-message">
        <p role="alert">로그인 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.</p>
        <Button onClick={()=>location.reload()}>다시 시도</Button>
      </div> : account === undefined ? <p role="status">로그인 확인 중…</p>
      : !account ? <p className="ops-message">챗봇에서 관리자 계정으로 로그인해 주세요.</p>
      : <Operations key={account.id} token={account.token}/>}
    </main>
  </div>
}

function QuestionTopics({report}: {report:Report}) {
  const [expanded,setExpanded] = useState(false)
  const topics = report.questionTopics
  return <section className="ops-topics">
    <div className="ops-row">
      <h2><ChartNoAxesColumn aria-hidden/>주제별 질문</h2>
      {topics.length > 3 && <button aria-expanded={expanded} aria-controls="topic-counts"
        onClick={()=>setExpanded(!expanded)}>{expanded ? '접기' : '전체 '+topics.length+'개 보기'}</button>}
    </div>
    {topics.length ? <ol id="topic-counts">
      {(expanded ? topics : topics.slice(0,3)).map(({topic,count})=><li key={topic}>
        <div className="ops-row"><span>{topic}</span><strong>{count.toLocaleString('ko-KR')}건</strong></div>
        <div className="ops-bar" aria-hidden><div style={{width:(100 * count / report.questions)+'%'}}/></div>
      </li>)}
    </ol> : <p className="ops-meta">첫 질문에 답하면 주제별 건수가 여기에 표시돼요.</p>}
  </section>
}

function Operations({token}:{token:string}) {
  const [report,setReport]=useState<Report>()
  const [past,setPast]=useState(false)
  const [busy,setBusy]=useState('')
  const [error,setError]=useState<Problem>()
  const [retry,setRetry]=useState(0)

  useEffect(()=>{
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    setError(undefined)
    request(token,undefined,signal).then(data=>{
      if (!controller.signal.aborted) { setReport(data); setPast(false) }
    }).catch(err=>{ if (!controller.signal.aborted) setError(problem(err,'load')) })
    return ()=>controller.abort()
  },[token,retry])

  async function run(action:'refresh'|'list'|'review', args:{id?:number;status?:string;note?:FormDataEntryValue|null}={}, history=past) {
    if (busy) return
    setBusy(action)
    setError(undefined)
    try {
      setReport(await request(token,{action,...args,past:history}))
      setPast(history)
    } catch(err) { setError(problem(err,action,args.id)) }
    finally { setBusy('') }
  }

  if (error?.action === 'access') return <p className="ops-message" role="alert">{error.message}</p>
  const warning = error && <p className="ops-warning" role="alert">{error.message}</p>
  if (!report) return error ? <div className="ops-message">
    {warning}<Button onClick={()=>setRetry(n=>n+1)}>다시 시도</Button>
  </div> : <p role="status">운영 현황을 불러오고 있어요.</p>

  const last=report.runs[0]
  const late=report.success && Date.now()-Date.parse(report.success)>75*60000
  const refreshing=busy==='refresh'
  return <>
    <dl className="ops-stats">
      <div><dt>학교 공지와 안내</dt><dd>{report.notices.toLocaleString('ko-KR')}건</dd></div>
      <div><dt>프로필을 저장한 회원</dt><dd>{report.profiles}명</dd></div>
      <div><dt>회원이 저장한 공지</dt><dd>{report.saved}건</dd></div>
      <div><dt>누적 질문 수</dt><dd>{report.questions.toLocaleString('ko-KR')}건</dd></div>
    </dl>
    {error?.action==='load' && warning}
    <QuestionTopics report={report}/>
    <div className="ops-columns">
      <section>
        <div className="ops-row">
          <h2><Newspaper aria-hidden/>학교 공지</h2>
          <Button disabled={!!busy} aria-busy={refreshing} onClick={()=>run('refresh')}>
            <RefreshCw className={refreshing?'animate-spin':''} aria-hidden/>
            {refreshing?'확인 중…':'새 공지 확인'}
          </Button>
        </div>
        <p className="ops-meta" role="status">{refreshing ? '학교 게시판에서 새 글과 수정된 공지를 찾고 있어요.'
          : report.success && '마지막 업데이트 · '+time(report.success)}</p>
        {error?.action==='refresh' ? warning : !refreshing && last && (!last.complete || late) &&
          <p className="ops-warning" role="alert">{!last.complete
            ? '공지를 모두 불러오지 못했어요. 잠시 후 다시 확인해 주세요.'
            : '공지를 확인한 지 75분이 넘었어요. 새 공지를 확인해 주세요.'}</p>}
        {report.runs.length ? <table>
          <caption className="sr-only">학교 게시판 확인 내역</caption>
          <thead><tr>{['확인 시각','결과','게시판','새 글·수정','오류'].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody>{report.runs.map(r=><tr key={r.finished_at}>
            <td><time dateTime={r.finished_at}>{time(r.finished_at)}</time></td>
            <td className={r.complete?'ops-ok':'ops-bad'}>{r.complete?'완료':'미완료'}</td>
            <td>{r.boards}개</td><td>{r.updated}건</td><td>{r.failures}건</td>
          </tr>)}</tbody>
        </table> : !refreshing && !error && <p className="ops-empty">아직 학교 게시판을 확인한 기록이 없어요.<br/>‘새 공지 확인’을 눌러 보세요.</p>}
      </section>
      <section>
        <div className="ops-row">
          <h2><MessageSquareText aria-hidden/>답변에 남긴 의견</h2>
          <div className="ops-votes">
            <ThumbsUp aria-hidden/><span className="sr-only">도움 됨</span>{report.summary.up}
            <ThumbsDown aria-hidden/><span className="sr-only">도움 안 됨</span>{report.summary.down}
          </div>
        </div>
        <p className="ops-meta">질문 원문은 작성자가 의견과 함께 보낸 경우에만 30일 동안 표시돼요.</p>
        <div className="ops-filter" role="group" aria-label="의견 보기">
          <button disabled={!!busy} aria-pressed={!past} onClick={()=>past && run('list',{},false)}>검토할 의견 {report.summary.pending}건</button>
          <button disabled={!!busy} aria-pressed={past} onClick={()=>!past && run('list',{},true)}>검토 내역</button>
        </div>
        {error?.action==='list' && warning}
        {!report.cases.length && <p className="ops-empty" role="status">{past?'아직 검토를 마친 의견이 없어요.':'검토할 의견이 없어요.'}</p>}
        {report.cases.map(item=><article key={item.id}>
          <div className="ops-row">
            <h3>{item.topic} · {feedbackReasons[item.reason]}</h3>
            <span className="ops-state">{states[item.status]}</span>
          </div>
          {item.shared_question && <blockquote>
            <strong>공유한 질문</strong>
            <p>{item.shared_question}</p>
          </blockquote>}
          {item.source_title && <p className="ops-meta">{item.source_title}</p>}
          {item.note && <p>{item.note}</p>}
          {item.decision && <p>검토 내용 · {item.decision}</p>}
          {error?.action==='review' && error.id===item.id && warning}
          {item.status==='reviewing' ? <form onSubmit={e=>{
            e.preventDefault()
            const status=((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value
            void run('review',{id:item.id,status,note:new FormData(e.currentTarget).get('note')})
          }}>
            <label htmlFor={'review-'+item.id}>검토 내용</label>
            <p id={'guide-'+item.id} className="ops-meta">수정한 내용이나 보류한 이유를 적어 주세요. 검토 기록은 챗봇 답변에 자동으로 반영되지 않아요.</p>
            <textarea id={'review-'+item.id} aria-describedby={'guide-'+item.id} name="note" maxLength={500} required
              onInvalid={e=>e.currentTarget.setCustomValidity('검토 내용을 적어 주세요.')}
              onInput={e=>e.currentTarget.setCustomValidity(e.currentTarget.value.trim() ? '' : '검토 내용을 적어 주세요.')}/>
            <Button disabled={!!busy} value="fixed">반영 완료로 표시</Button>
            <Button disabled={!!busy} value="dismissed" variant="outline">보류하기</Button>
          </form> : item.status!=='fixed' && <Button disabled={!!busy} variant="outline"
            onClick={()=>run('review',{id:item.id,status:'reviewing',note:''},false)}>{item.status==='dismissed'?'다시 검토':'검토 시작'}</Button>}
        </article>)}
      </section>
    </div>
  </>
}
