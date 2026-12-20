// Run explicitly against a local Supabase instance, never against a hosted project.
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { Pool } from 'pg'
import { createAlertStore } from '../server/alert-store.ts'
import { policyVersion, todayKst } from '../src/chat/account/alerts.ts'
import { removeTestMessages, signupMessage } from './signup-mail.ts'

test('로컬 Supabase에서 구독자별 후속 공지, 중복 방지와 읽음 상태를 검증한다', async () => {
  const { MORU_DATABASE_URL: dbUrl, MORU_SUPABASE_URL: api, MORU_PUBLISHABLE_KEY: key } = process.env
  if (!dbUrl || !key || api !== 'http://127.0.0.1:54321' || new URL(dbUrl).host !== '127.0.0.1:54322') {
    throw Error('로컬 Supabase에서만 실행할 수 있습니다.')
  }
  const db = new Pool({ connectionString:dbUrl })
  const store = createAlertStore(dbUrl)
  const tag = randomUUID()
  const users: string[] = []
  const mails: string[] = []
  const board = tag+'공지'
  const base = {title:'2027년 1학기 생활관 관생모집 안내', date:'2026-11-30', board, fetchedAt:'2026-12-18',
    text:'편입생 신청기간 추후 일정 공지',url:'https://www.joongbu.ac.kr/board.es?test='+tag}
  const next = {...base, title:'2027년 1학기 생활관 편입생 신청 일정', url:base.url+'-2', text:'신청 기간 2027.01.01 ~ 2027.01.30'}
  try {
    const permissions = await db.query(`select
      has_schema_privilege('moru_app','moru','USAGE') as app_access,
      has_table_privilege('moru_app','moru.profiles','UPDATE') as edit_profile,
      has_table_privilege('moru_app','auth.users','SELECT') as read_auth,
      has_schema_privilege('anon','moru','USAGE') as public_access,
      has_schema_privilege('authenticated','moru','USAGE') as direct_access`)
    assert.deepEqual(permissions.rows[0], {
      app_access:true, edit_profile:true, read_auth:false, public_access:false, direct_access:false,
    })
    for (const num of [1,2]) {
      const auth: SupabaseClient['auth'] = createClient(api,key,{auth:{persistSession:false,autoRefreshToken:false}}).auth
      const email = `moru-${tag}-${num}@example.com`
      const {data,error} = await auth.signUp({email,password:randomUUID()})
      if (error || !data.user) throw Error('로컬 가입 실패')
      users.push(data.user.id)
      assert.ok(!data.session, '이메일 인증 전에는 로그인할 수 없어야 합니다.')
      const {id,token} = await signupMessage(email)
      mails.push(id)
      const verified = await auth.verifyOtp({email,token,type:'email'})
      assert.equal(verified.data.session?.user.id,data.user.id)
    }
    const [a,b] = users
    const profile = {action:'profile',policyVersion, campus:'고양창의캠퍼스', major:'', grade:'3', group:'재학생', cohort:2024}
    await assert.rejects(store.change(a,{...profile,policyVersion:undefined}))
    await assert.rejects(store.change(a,{...profile,policyVersion:'obsolete'}))
    await store.change(b,{...profile,cohort:null})
    for (const grade of ['5','6']) await assert.rejects(store.change(a,{...profile,grade}))
    assert.equal(await store.remember(a,'동의 전','답변'), false)
    await assert.rejects(store.change(a,{...profile,campus:''}))
    const personal = {...profile, interests:['기숙사','장학금'], campus:'고양창의캠퍼스', historyEnabled:true}
    await assert.rejects(store.change(a,{...personal,interests:['기숙사','잘못된 값']}))
    await assert.rejects(store.change(a,{...personal,campus:'잘못된 캠퍼스'}))
    await assert.rejects(store.change(a,{...personal,historyEnabled:'true'}))
    assert.equal(await store.hasProfile(a),false)
    await store.change(a,personal)
    assert.equal(await store.hasProfile(a),true)
    await store.change(a,personal)
    const events = async () => (await db.query('select history_enabled from moru.consent_events where owner=$1 order by id',[a])).rows
    assert.deepEqual(await events(),[{history_enabled:true}])
    const savedProfile = (await store.dashboard(a,'')).user
    assert.deepEqual(savedProfile.interests,personal.interests)
    assert.equal(savedProfile.campus,personal.campus)
    assert.equal((await store.dashboard(b,'')).user.historyEnabled,false)
    for (let i=1; i<=31; i++) assert.equal(await store.remember(a,'질문'+i,'답변'),true)
    const records = await store.history(a)
    assert.equal(records.length,30)
    assert.equal(records.at(-1)?.question,'질문2')
    assert.deepEqual(await store.history(b),[])
    await store.change(b,{action:'deleteHistory',id:records[0].id})
    await store.change(b,{action:'deleteHistory',all:true})
    assert.equal((await store.history(a)).length,30)
    await store.change(a,{action:'deleteHistory',id:records[0].id})
    assert.equal((await store.history(a)).length,29)
    await store.change(a,{action:'deleteHistory',all:true})
    assert.deepEqual(await store.history(a),[])
    await store.change(a, profile)
    assert.deepEqual(await events(),[{history_enabled:true},{history_enabled:false}])
    assert.equal(await store.remember(a,'저장 중지','답변'),false)
    assert.deepEqual(await store.history(a),[])
    assert.equal((await store.dashboard(a,'')).user.cohort,2024)
    assert.equal((await store.dashboard(b,'')).user.cohort,null)
    await assert.rejects(store.change(a,{...profile,cohort:20241234}))
    await store.change(a,{...profile,cohort:null})
    assert.equal((await store.dashboard(a,'')).user.cohort,null)
    await store.sync([base])
    const save = {action:'save', url:base.url, watching:true}
    await store.change(a, {...save,group:'편입생',deadline:todayKst()})
    const pending = (await store.dashboard(a,'')).subscriptions[0]
    assert.equal(pending.deadline,'')
    assert.equal(pending.pending,true)
    await store.change(b, {...save,group:'재학생'})
    await store.sync([base,next])
    await store.sync([base,next])
    const first = await store.dashboard(a,'')
    assert.equal(first.subscriptions.length,1)
    assert.equal(first.subscriptions[0].deadline,'2027-01-30')
    assert.equal(first.alerts.filter(x=>x.url===next.url && x.summary.includes('관련 공지')).length,1)
    assert.equal((await store.dashboard(b,'')).alerts.length,0)
    await store.change(b,{...save,group:'편입생'})
    assert.equal((await store.dashboard(b,'')).subscriptions[0].deadline,'2027-01-30')
    await store.change(b,{...save,group:'재학생'})
    assert.equal((await store.dashboard(b,'')).subscriptions[0].deadline,'')
    await store.change(b,{action:'remove',id:first.subscriptions[0].id})
    await store.change(b,{action:'read',id:first.alerts[0].id})
    assert.equal((await store.dashboard(a,'')).alerts[0].seen,false)
    await store.change(a,{action:'read'})
    await store.sync([base,{...next,text:'신청 기간 2027.01.01 ~ 2027.02.03'}])
    await store.sync([base,{...next,text:'신청 기간 2027.01.01 ~ 2027.02.03'}])
    const updated = await store.dashboard(a,'')
    assert.equal(updated.alerts.length,2)
    assert.equal(updated.subscriptions[0].deadline,'2027-02-03')
    assert.match(updated.alerts[0].summary,/2027-01-30.*2027-02-03/)
    assert.equal(updated.alerts[1].seen,true)
    await store.sync([base,{...next,text:'신청 마감일 '+todayKst()}])
    await store.remind(Date.now(),a)
    const due = await store.dashboard(a,'')
    assert.equal(due.alerts.filter(x=>x.summary.includes('오늘 마감')).length,1)
    await store.change(a,{...save,group:'편입생',watching:false})
    assert.equal((await store.dashboard(a,'')).alerts.filter(x=>x.summary.includes('오늘 마감')).length,0)
    await store.change(a,{action:'remove',id:first.subscriptions[0].id})
    assert.equal((await store.dashboard(a,'')).alerts.length,0)
  } finally {
    await store.close()
    await db.query('delete from auth.users where id = any($1::uuid[]) and email like $2',[users, 'moru-'+tag+'-%@example.com'])
    await db.query('delete from moru.notice_versions where board=$1',[board])
    await db.end()
    await removeTestMessages(mails)
  }
})
