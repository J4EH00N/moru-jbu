import { useEffect, useState } from 'react'
import { useAuiState } from '@assistant-ui/react'
import { ArrowUpRight, Phone, ChevronDown, MessageSquare, Search, Settings2, Trash2 } from 'lucide-react'
import type { HistoryItem } from '../account/alerts.ts'
import './history.css'

type HistoryProps = {
  token: string
  localItems?: HistoryItem[]
  visible: boolean
  enabled: boolean
  settings: () => void
  remove: (id: number | 'all') => Promise<unknown>
}

const dateLabel = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
})

// 기존 기록은 summary()가 만든 텍스트다. 저장 형식과 검색 대상은 유지한다.
function HistoryAnswer({answer}: {answer:string}) {
  const lines: string[] = []
  const sources = []
  const contacts = []
  for (const [index,line] of answer.split(/\r?\n/).entries()) {
    const source = line.match(/^(?:(.+) )?(https:\/\/www\.joongbu\.ac\.kr\/\S+)$/)
    const contact = line.match(/^(.+?) (0\d{1,2}-\d{3,4}-\d{4})$/)
    if (source) {
      const [,title,url] = source
      const label = !title ? '원문 보기' : answer.includes('「'+title+'」') ? '공지 원문 보기' : title
      sources.push(<a key={index} href={url} target="_blank" rel="noreferrer" title={title}>
        <span>{label}</span><ArrowUpRight size={15} aria-hidden />
      </a>)
    } else if (contact) {
      const [,name,number] = contact
      contacts.push(<a key={index} href={'tel:'+number}>
        <Phone size={15} aria-hidden /><span>{name}<strong>{number}</strong></span>
      </a>)
    } else lines.push(line)
  }
  return <div className="moru-record-body">
    {lines.length > 0 && <p>{lines.join('\n')}</p>}
    {sources.length > 0 && <div className="moru-record-links">{sources}</div>}
    {contacts.length > 0 && <div className="moru-record-phones">{contacts}</div>}
  </div>
}

export function ChatHistory({token, localItems, visible, enabled, settings, remove}: HistoryProps) {
  const saving = useAuiState(s => enabled && s.thread.isRunning)
  const [remoteItems, setItems] = useState<HistoryItem[]>()
  const items = localItems ?? remoteItems
  const [query, setQuery] = useState('')
  const [confirm, setConfirm] = useState<number | 'all'>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'load' | 'delete'>()
  const [retry, setRetry] = useState(0)
  const keyword = query.trim().toLowerCase()
  const canDeleteAll = !keyword && !!items?.length && !saving && error !== 'load'

  useEffect(() => {
    if (busy) return
    setConfirm(undefined)
    if (!token || !visible || saving) return
    const controller = new AbortController()
    const {signal} = controller
    fetch('/api/alerts/history', {headers:{Authorization:'Bearer '+token}, signal})
      .then(res => { if (!res.ok) throw Error(); return res.json() })
      .then(data => {
        if (signal.aborted) return
        setItems(data)
        setConfirm(undefined)
        setError(current => current === 'load' ? undefined : current)
      })
      .catch(() => { if (!signal.aborted) setError('load') })
    return () => controller.abort()
  }, [token, visible, saving, busy, retry])

  async function deleteItem(id: number | 'all') {
    if (id === 'all' && !canDeleteAll) return
    if (confirm !== id) return setConfirm(id)
    setBusy(true)
    setError(undefined)
    try {
      await remove(id)
      if (!localItems) setItems(list => id === 'all' ? [] : list?.filter(item => item.id !== id))
    } catch {
      setError('delete')
    } finally {
      setConfirm(undefined)
      setBusy(false)
    }
  }

  const deleteButton = (id: number | 'all') => <div className="moru-history-actions">
    {confirm === id && <button disabled={busy} onClick={() => setConfirm(undefined)}>취소</button>}
    <button className="moru-delete" disabled={busy} onClick={() => deleteItem(id)}>
      <Trash2 size={14} aria-hidden />
      {id === 'all' ? (confirm === id ? items?.length + '건 모두 삭제' : '전체 삭제') : (confirm === id ? '삭제 확인' : '이 대화 삭제')}
    </button>
  </div>

  const results = items?.filter(({question, answer}) =>
    question.toLowerCase().includes(keyword) || answer.toLowerCase().includes(keyword))
  return <>
    <label className="moru-history-search">
      <Search size={16} aria-hidden />
      <input type="search" aria-label="대화 검색" placeholder="대화 검색" value={query}
        onChange={e => { setQuery(e.target.value); setConfirm(undefined) }} />
    </label>
    <div className="moru-history-list">
      {error && <p role="alert">
        {error === 'load' ? '기록을 불러오지 못했어요.' : '삭제하지 못했어요. 잠시 후 다시 시도해 주세요.'}
        <button onClick={() => { setError(undefined); setRetry(n => n + 1) }}>새로고침</button>
      </p>}
      {!items ? !error && <div className="moru-skeleton" role="status"><span className="sr-only">기록을 불러오고 있어요.</span></div> :
        !items.length ? <div className="moru-history-empty">
          <MessageSquare size={22} aria-hidden />
          <strong>저장된 대화가 없어요</strong>
          <p>{enabled ? '질문을 보내면 여기서 답변을 다시 볼 수 있어요.' : localItems ? '아래에서 기록 저장을 켜면 다음 대화부터 볼 수 있어요.' : '내 프로필에서 기록 저장을 켜면 다음 대화부터 볼 수 있어요.'}</p>
        </div> :
        !results?.length ? <p role="status">이 단어가 들어간 대화가 없어요. 다른 단어로 검색해 보세요.</p> :
        results.map(item => <details name="moru-records" className="moru-record" key={item.id}
          onToggle={event => {
            setConfirm(undefined)
            const row = event.currentTarget
            if (row.open) row.scrollIntoView({block: 'nearest'})
          }}>
          <summary title={item.question}>
            <MessageSquare size={15} aria-hidden />
            <strong>{item.question}</strong>
            <ChevronDown size={14} aria-hidden />
            <time dateTime={new Date(item.created).toISOString()}>{dateLabel.format(item.created)}</time>
          </summary>
          <HistoryAnswer answer={item.answer} />
          {deleteButton(item.id)}
        </details>)}
    </div>
    <div className="moru-history-tools">
      {confirm !== 'all' && <button onClick={settings} title={localItems ? '체험 중 기록 저장 켜기 또는 끄기' : '내 프로필에서 저장 설정 변경'}>
        <Settings2 size={16} aria-hidden />기록 저장 {enabled ? '켜짐' : '꺼짐'}
      </button>}
      {canDeleteAll && deleteButton('all')}
    </div>
  </>
}
