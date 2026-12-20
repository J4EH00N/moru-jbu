import { createHash } from 'node:crypto'
import { Pool } from 'pg'
import { campuses, emptyProfile, grades, groups, interests, isCohort, todayKst, type Group, type HistoryItem, type Profile, type Subscription } from '../src/chat/account/alerts.ts'
import { recommend } from './recommendations.ts'
import { createFeedback, saveFeedback } from './feedback.ts'
import type { Doc } from '../src/chat/types.ts'
import { changeSummary, deadlineOf, follows } from './notice-tracking.ts'

export class BadInput extends Error {}
const fields = `id, url, title, student_group as "groupName", watching,
  coalesce(deadline::text, '') as deadline, manual, latest_url as "latestUrl"`
const isGroup = (value: unknown): value is Group => value === '' || groups.some(g => g === value)
const isDay = (value: string) => /^20\d\d-\d\d-\d\d$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value)
const publicNotice = (doc: Doc) => doc.board?.endsWith('공지') && doc.url.startsWith('https://www.joongbu.ac.kr/board.es?')

export function createAlertStore(connectionString: string) {
  const db = new Pool({ connectionString, max: 4, connectionTimeoutMillis: 5000 })
  db.on('error', () => console.warn('모루 DB 연결이 끊겼습니다.'))
  let notices = new Map<string, Doc>()

  async function sync(docs: Doc[]) {
    const incoming = new Map(docs.filter(publicNotice).map(doc => [doc.url, doc]))
    const client = await db.connect()
    try {
      await client.query('begin')
      await client.query("select pg_advisory_xact_lock(hashtext('moru-notices'))")
      const previous = new Map((await client.query(
        'select distinct on (url) url, digest from moru.notice_versions order by url, id desc'
      )).rows.map(r => [r.url, r.digest]))
      const subs = (await client.query<Subscription>(`select ${fields} from moru.subscriptions where watching for update`)).rows
      const changes = []
      for (const doc of incoming.values()) {
        const digest = createHash('sha256').update(doc.title + '\n' + (doc.poster ?? doc.text.replace(/\s+/g, ' '))).digest('hex')
        if (previous.get(doc.url) !== digest) changes.push({ url: doc.url, title: doc.title, board: doc.board, posted: doc.date, digest })
      }
      const { rows } = await client.query(`insert into moru.notice_versions(url,title,board,posted,digest)
        select * from jsonb_to_recordset($1) as v(url text,title text,board text,posted text,digest text)
        order by posted,url returning id,url`, [JSON.stringify(changes)])
      for (const row of rows) {
        const doc = incoming.get(row.url)!
        for (const sub of subs) {
          const base = incoming.get(sub.url)
          const direct = sub.latestUrl === doc.url || sub.url === doc.url
          if (!direct && (!base || previous.has(doc.url) || !follows(base, doc, sub.groupName))) continue
          const oldSource = sub.url === doc.url && sub.latestUrl !== doc.url
          const deadline = sub.manual || oldSource ? sub.deadline : deadlineOf(doc, sub.groupName)
          const prefix = direct ? '구독한 공지가 수정됐어요.' : '관련 공지가 올라왔어요.'
          const summary = changeSummary(doc, sub.deadline, deadline)
          await client.query(`insert into moru.notifications(subscription,event_key,url,title,summary)
            values ($1,$2,$3,$4,$5) on conflict do nothing`,
            [sub.id, 'notice:' + row.id, doc.url, doc.title, [prefix, summary].filter(Boolean).join(' ')])
          if (oldSource) continue
          if (sub.deadline !== deadline) await client.query(
            "delete from moru.notifications where subscription=$1 and event_key like 'due:%' and not seen", [sub.id])
          await client.query('update moru.subscriptions set latest_url=$2, deadline=$3 where id=$1',
            [sub.id, doc.url, deadline || null])
          sub.deadline = deadline
          sub.latestUrl = doc.url
        }
      }
      await client.query('commit')
      notices = incoming
    } catch (e) {
      await client.query('rollback')
      throw e
    } finally { client.release() }
  }

  async function remind(now = Date.now(), owner?: string) {
    await db.query(`insert into moru.notifications(subscription,event_key,url,title,summary)
      select id, 'due:' || deadline || ':' || $1::date, latest_url, title,
        case when deadline = $1::date then '오늘 마감이에요. 마감 시각은 원문에서 확인하세요.'
        else '내일 마감이에요. 신청을 마쳤는지 확인하세요.' end
      from moru.subscriptions where watching and deadline between $1::date and $1::date + 1
        and ($2::uuid is null or owner=$2) on conflict do nothing`, [todayKst(now), owner ?? null])
  }

  async function dashboard(owner: string, email: string) {
    await remind(Date.now(), owner)
    const profile = (await db.query<Profile>(`select major, grade, cohort, student_group as "group", campus, interests,
      history_enabled as "historyEnabled" from moru.profiles where owner=$1`, [owner])).rows[0]
    if (profile?.grade && !grades.includes(profile.grade)) profile.grade = ''
    const subscriptions = (await db.query<Subscription>(`select ${fields} from moru.subscriptions
      where owner=$1 order by watching desc, deadline nulls last, id desc`, [owner])).rows
    const alerts = (await db.query(`select n.id,n.url,n.title,n.summary,n.seen,extract(epoch from n.created_at)::float8 * 1000 as created
      from moru.notifications n join moru.subscriptions s on s.id=n.subscription
      where s.owner=$1 order by n.id desc limit 100`, [owner])).rows
    const recommendations = profile ? recommend(notices.values(), profile,
      new Set(subscriptions.flatMap(s => [s.url, s.latestUrl]))) : []
    return { user: { name: email, configured: !!profile?.campus, ...(profile ?? emptyProfile) }, subscriptions, alerts, recommendations }
  }

  async function remember(owner: string, question: string, answer: string) {
    const client = await db.connect()
    try {
      await client.query('begin')
      // Serialize turns from multiple devices with preference changes.
      const profile = await client.query('select history_enabled from moru.profiles where owner=$1 for update', [owner])
      const enabled = profile.rows[0]?.history_enabled === true
      if (enabled) {
        await client.query('insert into moru.chat_history(owner,question,answer) values ($1,$2,$3)', [owner,question,answer])
        await client.query(`delete from moru.chat_history where owner=$1 and id in
          (select id from moru.chat_history where owner=$1 order by id desc offset 30)`, [owner])
      }
      await client.query('commit')
      return enabled
    } catch (err) {
      await client.query('rollback')
      throw err
    } finally { client.release() }
  }

  async function history(owner: string) {
    return (await db.query<HistoryItem>(`select id, question, answer, extract(epoch from created_at)::float8 * 1000 as created
      from moru.chat_history where owner=$1 order by id desc limit 30`, [owner])).rows
  }

  async function change(owner: string, input: Record<string, unknown>) {
    const { action, major, grade, group, url, watching, deadline, id } = input
    if (action === 'profile') {
      const cohort = input.cohort ?? null
      const {campus = '', interests: selected = [], historyEnabled = false} = input
      if (cohort !== null && !isCohort(cohort)) throw new BadInput()
      if (!campuses.some(c => c === campus) || typeof historyEnabled !== 'boolean' ||
          !Array.isArray(selected) || selected.length > interests.length || !selected.every(value=>interests.includes(value))) throw new BadInput()
      if (typeof major !== 'string' || major.length > 64 || typeof grade !== 'string' ||
          (grade !== '' && !grades.includes(grade)) || !isGroup(group)) throw new BadInput()
      await db.query(`insert into moru.profiles(owner,major,grade,student_group,cohort,campus,interests,history_enabled)
        values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (owner) do update set major=$2,grade=$3,student_group=$4,
        cohort=$5,campus=$6,interests=$7,history_enabled=$8`,
        [owner, major.trim(), grade, group, cohort, campus, [...new Set(selected)], historyEnabled])
    } else if (action === 'deleteHistory' && (input.all === true || Number.isSafeInteger(id))) {
      await db.query('delete from moru.chat_history where owner=$1 and ($2::int is null or id=$2)', [owner, input.all === true ? null : id])
    } else if (action === 'save') {
      const doc = typeof url === 'string' && notices.get(url)
      if (!doc || typeof watching !== 'boolean' || !isGroup(group) || typeof deadline !== 'string' ||
          (deadline && !isDay(deadline))) throw new BadInput()
      const latest = (await db.query('select latest_url from moru.subscriptions where owner=$1 and url=$2',[owner,url])).rows[0]
      const source = notices.get(latest?.latest_url) ?? doc
      await db.query(`with saved as (insert into moru.subscriptions(owner,url,title,latest_url,student_group,watching,deadline,manual)
        values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict(owner,url) do update
        set student_group=$5,watching=$6,deadline=$7,manual=$8 returning id, deadline, watching)
        delete from moru.notifications n using saved s where n.subscription=s.id and not n.seen
          and n.event_key like 'due:%' and (not s.watching or s.deadline is null or split_part(n.event_key,':',2) <> s.deadline::text)`,
        [owner, doc.url, doc.title, source.url, group, watching, deadline || deadlineOf(source, group) || null, !!deadline])
    } else if (action === 'remove' && Number.isSafeInteger(id)) {
      await db.query('delete from moru.subscriptions where owner=$1 and id=$2', [owner,id])
    } else if (action === 'read' && (id === undefined || Number.isSafeInteger(id))) {
      await db.query(`update moru.notifications n set seen=true from moru.subscriptions s
        where s.owner=$1 and s.id=n.subscription and ($2::int is null or n.id=$2)`, [owner, id ?? null])
    } else throw new BadInput()
  }

  async function tracked() {
    const { rows } = await db.query(`select url,latest_url from moru.subscriptions where watching`)
    return new Set<string>(rows.flatMap(r => [r.url, r.latest_url]))
  }
  async function claimRefresh(ticket: string) {
    const result = await db.query(`delete from moru.refresh_ticket
      where ticket=$1 and issued_at > now() - interval '4 minutes' returning issued_at`, [ticket])
    return result.rowCount === 1
  }
  async function hasPreferences() {
    return (await db.query(`select exists(select 1 from moru.profiles where major <> '' or grade <> '' or
      student_group <> '' or cohort is not null or campus <> '' or cardinality(interests)>0) as enabled`)).rows[0].enabled
  }
  const feedback = createFeedback((id, answer, vote) => saveFeedback(db, id, answer, vote))
  async function deleteAccount(owner: string, session: string) {
    const result = await db.query('select moru.delete_account($1, $2) as deleted', [owner, session])
    return result.rows[0].deleted === true
  }
  return { deleteAccount, claimRefresh, sync, remind, dashboard, change, tracked, hasPreferences, remember, history, feedback, close: () => db.end() }
}
