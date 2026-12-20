import { useEffect, useState } from 'react'
import { feedbackReasons, type FeedbackReason } from '../feedback/feedback.ts'
import { Button } from '@/components/ui/button'

const states = {new:'접수', reviewing:'검토 중', fixed:'반영 완료', dismissed:'보류'}
type Report = {
  profiles:number; saved:number; questions:number; notices:number; success:string|null
  runs:{finished_at:string; complete:boolean; boards:number; updated:number; failures:number}[]
  summary:{up:number;down:number;pending:number}
  cases:{id:number;topic:string;reason:FeedbackReason;status:keyof typeof states;note:string;
    source_title:string|null;decision:string}[]
}
const time = (date:string)=>new Date(date).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit'})

async function request(token:string, body?:object, signal?:AbortSignal):Promise<Report> {
  const response = await fetch('/api/alerts/admin',{
    method:body?'POST':'GET', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:body && JSON.stringify(body), signal:signal ?? AbortSignal.timeout(150000),
  })
  if (!response.ok) throw Error((await response.json().catch(()=>null))?.error ?? '운영 정보를 확인할 수 없어요.')
  return response.json()
}

export function Operations({token}:{token:string}) {
  const [report,setReport]=useState<Report>()
  const [past,setPast]=useState(false)
  const [busy,setBusy]=useState('')
  const [error,setError]=useState('')
  useEffect(()=>{
    const controller = new AbortController()
    request(token,undefined,controller.signal).then(data=>{
      if (!controller.signal.aborted) { setReport(data); setPast(false) }
    }).catch(()=>{if(!controller.signal.aborted) setError('운영 정보를 불러오지 못했어요.')})
    return ()=>controller.abort()
  },[token])
  async function run(action:string, args:object={}, history=past) {
    if (busy) return
    setBusy(action)
    setError('')
    try {
      setReport(await request(token,{action,...args,past:history}))
      setPast(history)
    } catch(e) { setError(e instanceof Error ? e.message : '처리하지 못했어요.') }
    finally {setBusy('')}
  }
  const last=report?.runs[0]
  const late=report?.success && Date.now()-Date.parse(report.success)>75*60000
  return <div className="moru-ops">
    {error && <p className="moru-error" role="alert">{error}</p>}
    {!report ? error ? <Button onClick={()=>run('list')}>다시 시도</Button> : <p role="status">운영 정보 확인 중…</p> : <>
      <div className="moru-row"><strong>학교 공지 {report.notices}건</strong>
        <Button disabled={!!busy} onClick={()=>run('refresh')}>{busy==='refresh'?'수집 중…':'다시 수집'}</Button></div>
      {(late || last && !last.complete) && <p className="moru-error" role="alert">공지 갱신을 확인해 주세요. {last?.failures ? '오류 '+last.failures+'건' : ''}</p>}
      <details><summary>마지막 성공 · {report.success?time(report.success):'기록 없음'}</summary>
        {report.runs.map(r=><p key={r.finished_at}>{time(r.finished_at)} · {r.complete?'완료':'미완료'} · 게시판 {r.boards}개 · 변경 {r.updated}건 · 오류 {r.failures}건</p>)}
      </details>
      <p>프로필 {report.profiles}개 · 저장 공지 {report.saved}건 · 서버 시작 후 질문 {report.questions}건</p>
      <div className="moru-row"><strong>답변 피드백 · 미처리 {report.summary.pending}건</strong>
        <button type="button" disabled={!!busy} onClick={()=>run('list',{},!past)}>{past?'미처리 보기':'처리 내역'}</button></div>
      <p>도움 됨 {report.summary.up}건 · 도움 안 됨 {report.summary.down}건</p>
      {!report.cases.length && <p>{past?'처리한 의견이 없어요.':'검토할 의견이 없어요.'}</p>}
      {report.cases.map(item=><article key={item.id}>
        <strong>{item.topic} · {states[item.status]}</strong>
        <p>{feedbackReasons[item.reason]}</p>
        {item.source_title && <p>{item.source_title}</p>}
        {item.note && <p>{item.note}</p>}
        {item.decision && <p>처리 근거 · {item.decision}</p>}
        {item.status==='reviewing' ? <form onSubmit={e=>{
          e.preventDefault()
          const status=((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value
          void run('review',{id:item.id,status,note:new FormData(e.currentTarget).get('note')})
        }}>
          <textarea aria-label="처리 근거" name="note" maxLength={500} placeholder="확인한 내용과 처리 근거" required/>
          <Button disabled={!!busy} value="fixed">반영 완료</Button>
          <Button disabled={!!busy} value="dismissed" variant="outline">보류</Button>
        </form> : item.status!=='fixed' && <Button disabled={!!busy}
          onClick={()=>run('review',{id:item.id,status:'reviewing',note:''},false)}>검토 시작</Button>}
      </article>)}
    </>}
  </div>
}
