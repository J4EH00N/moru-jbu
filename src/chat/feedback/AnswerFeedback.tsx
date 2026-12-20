import { useEffect, useRef, useState } from 'react'
import { Check, LoaderCircle, ThumbsDown, ThumbsUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { feedbackNoteLimit, feedbackReasons, type FeedbackReason, type Vote } from './feedback.ts'
import './feedback.css'

const reasons = Object.entries(feedbackReasons) as [FeedbackReason, string][]

export function AnswerFeedback({ id, question }: {id: string; question: string}) {
  const [share, setShare] = useState(false)
  const [vote, setVote] = useState<Vote | null>(null)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<FeedbackReason>()
  const [note, setNote] = useState('')
  const [sending, setSending] = useState<'up' | 'down' | 'cancel'>()
  const busy = !!sending
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const downButton = useRef<HTMLButtonElement>(null)
  const liked = vote?.rating === 'up'
  const disliked = vote?.rating === 'down'

  useEffect(() => {
    if (open) form.current?.scrollIntoView({block:'nearest'})
  }, [open, error])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  function toggleForm() {
    if (busy) return
    setError('')
    setNotice('')
    setReason(disliked ? vote.reason : undefined)
    setNote(disliked ? vote.note : '')
    setShare(disliked && !!vote.sharedQuestion)
    setOpen(!open)
    if (open) downButton.current?.focus({preventScroll:true})
  }

  async function submit(next: Vote | null) {
    if (busy) return
    setSending(next?.rating ?? (open ? 'cancel' : 'up'))
    setError('')
    setNotice('')
    try {
      const payload = next?.rating === 'down' && next.sharedQuestion
        ? {rating:next.rating, reason:next.reason, note:next.note, shareQuestion:true, question:next.sharedQuestion}
        : next ?? {rating:null}
      const response = await fetch('/api/feedback', {
        method:'POST', credentials:'omit', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id,...payload}),
      })
      if (response.status === 410) {
        setError('평가 시간이 지났어요. 다시 질문한 뒤 의견을 보내 주세요.')
        return
      }
      if (!response.ok) throw Error()
      setVote(next)
      setOpen(false)
      setNote('')
      setNotice(next?.rating === 'down' && next.sharedQuestion ? '질문과 의견을 보냈어요'
        : next ? '의견을 보냈어요' : '평가를 취소했어요')
      if (open) requestAnimationFrame(() => downButton.current?.focus({preventScroll:true}))
    } catch {
      setError('의견을 저장하지 못했어요. 다시 시도해 주세요.')
    } finally {
      setSending(undefined)
    }
  }

  return <>
    <Button type="button" variant="ghost" size="icon" className="moru-vote" aria-disabled={busy}
      aria-busy={sending === 'up'} aria-label="도움이 됐어요" title={liked ? '평가 취소' : '도움이 됐어요'} aria-pressed={liked}
      onClick={() => submit(liked ? null : {rating:'up'})}>
      {sending === 'up' ? <LoaderCircle className="animate-spin" aria-hidden /> : <ThumbsUp aria-hidden strokeWidth={1.7} />}
    </Button>
    <Button type="button" ref={downButton} variant="ghost" size="icon" className="moru-vote" aria-disabled={busy}
      aria-label="도움이 안 됐어요" title={disliked ? '의견 수정 또는 취소' : '도움이 안 됐어요'}
      aria-pressed={disliked} aria-expanded={open} onClick={toggleForm}>
      <ThumbsDown aria-hidden strokeWidth={1.7} />
    </Button>
    <span className="moru-vote-status" aria-live="polite">
      {notice && <><Check className="moru-done" aria-hidden size={14} /><span className="max-[380px]:sr-only">{notice}</span></>}
    </span>
    {!open && error && <p role="alert" className="moru-vote-error">{error}</p>}
    {open && <form className="moru-feedback" ref={form} aria-label="답변 피드백" method="post" action="/api/feedback"
      onKeyDown={e => { if (e.key === 'Escape' && !busy) toggleForm() }}
      onSubmit={e => { e.preventDefault(); if (reason) void submit({rating:'down', reason, note:note.trim(), sharedQuestion:share ? question : undefined}) }}>
      <fieldset disabled={busy}>
        <legend>어떤 점이 아쉬웠나요?</legend>
        <div className="moru-reasons">
          {reasons.map(([value, label]) => <label key={value}>
            <input type="radio" className="sr-only" name="reason" value={value} checked={reason === value}
              onChange={() => setReason(value)} />{label}
          </label>)}
        </div>
        <textarea name="note" aria-label="추가 의견 (선택)" rows={2} value={note} maxLength={feedbackNoteLimit}
          placeholder="어떤 부분을 고치면 좋을까요? (선택)" onChange={e => setNote(e.target.value)} />
        {question && <>
          <div className="moru-share">
            <input id={'share-'+id} type="checkbox" name="shareQuestion" checked={share}
              aria-describedby={'share-help-'+id} onChange={e => setShare(e.currentTarget.checked)}/>
            <label htmlFor={'share-'+id}>이 질문도 운영자에게 보내기 (선택)</label>
          </div>
          {share && <blockquote>{question}</blockquote>}
          <p id={'share-help-'+id}>운영자는 공유한 질문을 30일 동안 볼 수 있어요. 학번이나 연락처가 있다면 공유하지 마세요.</p>
        </>}
        {error && <p role="alert">{error}</p>}
        <div className="moru-feedback-actions">
          {disliked && <Button type="button" variant="ghost" size="sm" aria-busy={sending === 'cancel'} onClick={() => submit(null)}>평가 취소</Button>}
          <Button type="button" variant="ghost" size="sm" onClick={toggleForm}>닫기</Button>
          <Button type="submit" size="sm" aria-busy={sending === 'down'} disabled={!reason || busy}>{disliked ? '수정하기' : '의견 보내기'}</Button>
        </div>
      </fieldset>
    </form>}
  </>
}
