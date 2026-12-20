import { useEffect, useId, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { policyVersion, campuses, grades, groups, interests, lastCohort, type Group, type Profile } from './alerts.ts'
import contactList from '../data/contacts.json' with { type: 'json' }

const majors = [...new Set(contactList.flatMap(contact => contact.majors ?? []))].sort()

export function Groups({value,label}: {value: Group; label: string}) {
  return <label>{label}<select name="group" defaultValue={value}><option value="">선택 안 함</option>
    {groups.map(g=><option key={g}>{g}</option>)}</select></label>
}

export function PrivacyNotice({consent = false}: {consent?: boolean}) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  return <div className="moru-privacy">
    <div className="moru-privacy-row">
      {consent && <label className="moru-choice">
        <input type="checkbox" required name="consent"
          onInvalid={e=>e.currentTarget.setCustomValidity('개인정보 수집·이용에 동의해야 학교 정보를 저장할 수 있어요.')}
          onChange={e=>e.currentTarget.setCustomValidity('')}/>개인정보 수집·이용 동의 (필수)
      </label>}
      <button type="button" className="moru-link" aria-expanded={expanded} aria-controls={id}
        onClick={()=>setExpanded(!expanded)}>
        {consent ? expanded ? '접기' : '내용 보기' : '개인정보 처리방침'}
      </button>
    </div>
    <div id={id} hidden={!expanded}>
      <p>모루 운영팀 · 시행일 {policyVersion}</p>
      <p>학교 Google 로그인 시 Supabase가 이메일과 계정 식별 정보를 처리해 중부대학교 구성원인지 확인해요. 첫 로그인 때 모루 계정이 만들어져요.</p>
      <p>캠퍼스는 공지와 문의처를 구분하는 데 필요해요. 입학 연도, 학년, 재학 상태, 전공과 관심 분야는 선택 사항이며 맞춤 안내에 사용해요.</p>
      <p>저장한 공지와 알림, 프로필, 동의 내역은 탈퇴할 때 삭제해요. 선택 정보는 내 프로필에서 지울 수 있어요. 복구용 프로필과 저장한 공지 사본은 최대 7일간 보관하고 탈퇴하면 바로 삭제해요.</p>
      <p>질문은 Azure 서버에서 처리해요. 대화 저장을 켜면 최근 질문과 답변 30건을 Supabase에 보관해요. 저장을 꺼도 이전 기록은 남으며 대화 기록에서 직접 삭제할 수 있어요.</p>
      <p>질문 수는 계정과 연결하지 않고 주제별로 집계해요. ‘도움이 안 됐어요’에서 질문도 보내기로 선택하면 운영자가 답변을 검토할 때 해당 질문을 30일 동안 볼 수 있어요. 공유한 질문은 30일이 지나면 매시간 실행되는 삭제 작업에서 지워요.</p>
      <p>답변 피드백과 공유한 질문은 계정과 연결하지 않아 탈퇴해도 바로 삭제되지 않아요. 질문이나 의견에 학번이나 연락처를 적지 마세요.</p>
      <p>동의하지 않아도 로그인 없이 검색할 수 있어요. 탈퇴는 내 프로필에서 할 수 있어요.</p>
      <a href="mailto:wogns7930@jmail.ac.kr">문의 · wogns7930@jmail.ac.kr</a>
    </div>
  </div>
}

type SchoolProps = {
  user: Profile & { configured: boolean; name: string }
  busy: boolean
  error: string
  save: (values: Profile) => void
  signOut: () => void
  operator?: boolean
  submitLabel: string
  withdraw: () => void
}

export function SchoolProfile({user,busy,error,save,signOut,withdraw,operator,submitLabel}: SchoolProps) {
  const notice = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (!error) return
    notice.current?.focus({preventScroll:true})
    notice.current?.scrollIntoView({block:'center'})
  }, [error])
  const [campus, setCampus] = useState(user.campus)
  const [selected, setSelected] = useState(user.interests)
  const [history, setHistory] = useState(user.historyEnabled)
  return <form className="moru-form moru-profile" onSubmit={e=>{
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    save({major:String(fields.get('major')), grade:String(fields.get('grade')), group:fields.get('group') as Group,
      cohort: fields.get('cohort') ? Number(fields.get('cohort')) : null, campus, interests:selected, historyEnabled:history})
  }}>
    {user.configured && <div className="moru-row"><p className="moru-muted">{user.name}</p>
      {operator && <a className="moru-link shrink-0 py-2" href="/admin">운영 관리</a>}</div>}
    <p className="moru-muted">소속 캠퍼스를 선택해 주세요. 다른 학교 정보는 비워 둬도 돼요.</p>
    <label>캠퍼스 (필수)<select name="campus" required value={campus}
      onInvalid={e=>e.currentTarget.setCustomValidity('소속 캠퍼스를 선택해 주세요.')}
      onChange={e=>{ e.currentTarget.setCustomValidity(''); setCampus(e.target.value as Profile['campus']) }}>
      <option value="" disabled>캠퍼스 선택</option>{campuses.map(c=><option key={c}>{c}</option>)}
    </select></label>
    <div className="moru-school-fields">
      <label>입학 연도<select name="cohort" defaultValue={user.cohort ?? ''}>
        <option value="">선택 안 함</option>
        {Array.from({length:lastCohort-1999}, (_,i)=>lastCohort-i).map(year=>
          <option key={year} value={year}>{year}년</option>)}
      </select></label>
      <label>현재 학년<select name="grade" defaultValue={user.grade}><option value="">선택 안 함</option>
        {grades.map(n=><option key={n} value={n}>{n}학년</option>)}
      </select></label>
      <Groups label="재학 상태" value={user.group}/>
    </div>
    <label>학과 또는 전공<input name="major" list="moru-majors" placeholder="정보보호학전공" defaultValue={user.major} maxLength={64}/></label>
    <datalist id="moru-majors">{majors.map(m=><option key={m} value={m}/>)}</datalist>
    <fieldset><legend>관심 분야</legend>
      <div className="moru-interests">{interests.map(item=>{
        const checked = selected.includes(item)
        return <button type="button" key={item} aria-pressed={checked} onClick={()=>setSelected(checked
          ? selected.filter(v=>v!==item) : [...selected,item])}>
          {checked && <Check size={14} aria-hidden/>}{item}
        </button>
      })}</div>
    </fieldset>
    <div className="moru-history-choice">
      <label className="moru-choice"><input type="checkbox" name="history" aria-describedby="moru-history-help" checked={history} onChange={e=>setHistory(e.target.checked)}/>
        대화 기록 저장 (선택)</label>
      <p id="moru-history-help" className="moru-muted">켜면 다른 기기에서도 최근 대화 30건을 다시 볼 수 있어요.<br/>
        긴급 상담 번호를 안내한 대화는 저장하지 않아요.</p>
    </div>
    {!user.configured && <PrivacyNotice consent/>}
    {error && <p ref={notice} tabIndex={-1} className="moru-error" role="alert">{error}</p>}
    <Button type="submit" disabled={busy}>{submitLabel}</Button>
    <Button className="moru-logout" type="button" disabled={busy} onClick={signOut}>로그아웃</Button>
    {user.configured && <PrivacyNotice/>}
    <button type="button" className="moru-guest" disabled={busy} onClick={withdraw}>회원 탈퇴</button>
  </form>
}
