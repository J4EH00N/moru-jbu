// Only the local Mailpit inbox and a unique test recipient may be used here.
import { setTimeout as pause } from 'node:timers/promises'

const inbox = 'http://127.0.0.1:54324/api/v1'
type TestMail = { ID: string; Subject: string; To: {Address: string}[] }

export async function signupMessage(email: string, except?: string) {
  if (!/^moru-[a-f0-9-]+@example\.com$/.test(email)) throw Error('로컬 테스트용 주소만 허용됩니다.')
  for (let i = 0; i < 40; i++) {
    const search = await fetch(inbox+'/search?query='+encodeURIComponent('to:'+email))
    if (!search.ok) throw Error('로컬 메일함을 열지 못했습니다.')
    const {messages}: {messages:TestMail[]} = await search.json()
    const mail = messages.find(m=>m.ID!==except && m.To.length===1 && m.To[0].Address===email)
    if (mail) {
      const result = await fetch(inbox+'/message/'+encodeURIComponent(mail.ID))
      const {HTML} = await result.json()
      const token = HTML?.match(/>\s*(\d{6})\s*<\/div>/)?.[1]
      if (!token || mail.Subject !== '모루 회원가입 인증번호' || !HTML.includes('10분')) {
        throw Error('가입 메일 양식과 인증번호 길이를 확인하세요.')
      }
      return {id:mail.ID,token}
    }
    await pause(200)
  }
  throw Error('로컬 인증 메일이 도착하지 않았습니다.')
}

export async function removeTestMessages(ids: string[]) {
  if (!ids.length || ids.some(id=>!id)) return
  const res = await fetch(inbox+'/messages', {method:'DELETE',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({IDs:ids})})
  if (!res.ok) throw Error('테스트 메일을 정리하지 못했습니다.')
}
