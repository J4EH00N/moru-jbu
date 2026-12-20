import { useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { campuses, emptyProfile, grades, groups, interests, lastCohort, type Group, type Profile } from './alerts.ts'
import contactList from '../data/contacts.json' with { type: 'json' }

const majors = [...new Set(contactList.flatMap(contact => contact.majors ?? []))].sort()

export function Groups({value,label}: {value: Group; label: string}) {
  return <label>{label}<select name="group" defaultValue={value}><option value="">선택 안 함</option>
    {groups.map(g=><option key={g}>{g}</option>)}</select></label>
}

type SchoolProps = {
  user: Profile & { configured: boolean; name: string }
  busy: boolean
  error: string
  save: (values: Profile) => void
  signOut: () => void
}

export function SchoolProfile({user,busy,error,save,signOut}: SchoolProps) {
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
    {user.configured && <p className="moru-muted">{user.name}</p>}
    <p className="moru-muted">모두 선택 사항이에요. 학번에 맞는 수강 학점을 안내하고 관심 있는 공지를 골라 드려요.</p>
    <div className="moru-school-fields">
      <label>학번<select name="cohort" defaultValue={user.cohort ?? ''}>
        <option value="">입학 연도 선택</option>
        {Array.from({length:lastCohort-1999}, (_,i)=>lastCohort-i).map(year=>
          <option key={year} value={year}>{String(year).slice(-2)}학번</option>)}
      </select></label>
      <label>현재 학년<select name="grade" defaultValue={user.grade}><option value="">선택 안 함</option>
        {grades.map(n=><option key={n} value={n}>{n}학년</option>)}
      </select></label>
      <label>캠퍼스<select name="campus" value={campus} onChange={e=>setCampus(e.target.value as Profile['campus'])}>
        <option value="">선택 안 함</option>{campuses.map(c=><option key={c}>{c}</option>)}
      </select></label>
      <Groups label="재학 상태" value={user.group}/>
    </div>
    {campus===campuses[1] && <p className="moru-muted">충청국제캠퍼스는 현재 두 캠퍼스 공통 공지만 추천해요.</p>}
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
    {error && <p ref={notice} tabIndex={-1} className="moru-error" role="alert">{error}</p>}
    <Button type="submit" disabled={busy}>{user.configured ? '변경 사항 저장' : '저장하고 계속'}</Button>
    {user.configured
      ? <Button className="moru-logout" type="button" disabled={busy} onClick={signOut}>로그아웃</Button>
      : <button className="moru-later" type="button" disabled={busy} onClick={()=>save(emptyProfile)}>나중에 입력할게요</button>}
  </form>
}
