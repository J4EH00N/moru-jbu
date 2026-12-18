import { useEffect, useState, type FormEvent } from 'react'
import type { SupabaseClient, AuthError } from '@supabase/supabase-js'
import { Button } from '@/components/ui/button'

export type Confirmation = { email: string; sentAt: number | null }

export function emailError(error: AuthError, fallback: string) {
  if (error.status === 429) return '메일 발송이나 인증 요청이 많아요. 잠시 뒤 다시 시도해 주세요.'
  if (error.code === 'email_address_not_authorized' || error.message.includes('Email address not authorized'))
    return '현재 테스트 중이라 등록된 팀 이메일로만 가입할 수 있어요.'
  if (error.status && error.status >= 500) return '메일 인증 서비스에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.'
  return fallback
}

type Props = {
  byCode: boolean
  client: SupabaseClient
  pending: Confirmation
  changeEmail: () => void
  resent: (confirmation: Confirmation) => void
  busy: boolean
  run: (task: () => Promise<void>) => Promise<void>
}

export function SignupConfirmation({client,byCode,pending,changeEmail,resent,busy,run}: Props) {
  const {email,sentAt} = pending
  const [code,setCode] = useState('')
  const [now,setNow] = useState(Date.now)
  const remaining = sentAt ? Math.max(0, Math.ceil((sentAt + 600_000 - now)/1000)) : 0
  const cooldown = Math.max(0,remaining - 540)
  useEffect(()=>{
    if (sentAt === null || !remaining) return
    const timer = setInterval(()=>setNow(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[sentAt, remaining > 0])

  const verify = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!byCode || busy || code.length !== 6) return
    void run(async ()=>{
      const {data,error} = await client.auth.verifyOtp({email,token:code,type:'email'})
      if (error) throw Error(emailError(error,'인증번호가 틀렸거나 만료됐어요. 가장 최근에 받은 번호를 확인해 주세요.'))
      if (!data.session) throw Error('인증을 마치지 못했어요. 다시 로그인해 주세요.')
    })
  }
  const resend = () => {
    if (busy || cooldown) return
    void run(async ()=>{
      const {error} = await client.auth.resend({type:'signup',email,
        options: byCode ? undefined : {emailRedirectTo:location.origin}})
      if (error) throw Error(emailError(error,'인증 메일을 보내지 못했어요. 이메일 주소를 확인해 주세요.'))
      const time = Date.now()
      setNow(time)
      setCode('')
      resent({email,sentAt:time})
    })
  }
  return <form className="moru-form moru-verification" onSubmit={verify}>
    <p className="moru-muted"><strong>{email}</strong><br/>
      {!byCode ? '메일에 있는 인증 링크를 이 브라우저에서 열어 주세요. 인증을 마치면 학교 정보를 입력할 수 있어요.' :
        sentAt === null ? '아직 이메일 인증을 마치지 않았어요. 받은 번호를 입력하거나 새로 요청하세요.' :
        remaining ? '메일로 받은 인증번호 6자리를 입력해 주세요.' : '인증 시간이 지났어요. 새 번호를 요청해 주세요.'}
    </p>
    {byCode && <><label><span className="moru-row">인증번호
      {remaining > 0 && <span className="moru-clock" role="timer" aria-label="남은 시간">
        {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2,'0')}
      </span>}
    </span>
    <input name="otp" aria-label="인증번호" type="text" inputMode="numeric" autoComplete="one-time-code"
      autoFocus required placeholder="000000" value={code} onChange={event=>setCode(event.target.value.replace(/\D/g,'').slice(0,6))}/>
    </label>
    <Button type="submit" disabled={code.length!==6 || busy}>{busy ? '잠시만 기다려 주세요' : '인증하고 계속'}</Button></>}
    <div className="moru-row">
      <button type="button" disabled={busy} onClick={changeEmail}>이메일 변경</button>
      <button type="button" onClick={resend} disabled={busy || cooldown>0}>
        {byCode ? '인증번호 다시 받기' : '인증 메일 다시 받기'}{cooldown>0 && ' ('+cooldown+'초)'}
      </button>
    </div>
    <p className="moru-muted">메일이 안 보이면 스팸함도 확인해 주세요.{byCode && ' 번호는 발송 후 10분 동안 유효해요.'}</p>
  </form>
}
