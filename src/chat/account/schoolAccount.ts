import type { User } from '@supabase/supabase-js'

export const schoolDomain = 'jmail.ac.kr'

// On the server, call only after auth.getUser has validated this same token.
// The primary provider can still be "email" on accounts linked to Google.
export function isSchoolSession(user: Pick<User,'email'|'identities'>, token: string) {
  const email = user.email?.toLowerCase()
  if (!email || !/^[^@\s]+@jmail[.]ac[.]kr$/.test(email)) return false
  if (!user.identities?.some(({provider,identity_data:data}) =>
    provider === 'google' && data?.email_verified === true && data.email?.toLowerCase() === email)) return false
  try {
    const payload = token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')
    const {amr} = JSON.parse(atob(payload))
    return Array.isArray(amr) && amr.some(item => item?.method === 'oauth')
  } catch { return false }
}
