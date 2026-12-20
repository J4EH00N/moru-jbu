import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { corpusReader } from '../server/corpus.ts'
import { changeSummary, deadlineOf, follows, noticeDates } from '../server/notice-tracking.ts'
import { refreshNotices } from '../server/refresh-notices.ts'
import { Readable } from 'node:stream'
import { daysLeft, emptyProfile, isCohort, type Profile } from '../src/chat/account/alerts.ts'
import { createChat, createChatRoute } from '../server/chat.ts'
import { isOperator } from '../server/alerts.ts'
import { recommend } from '../server/recommendations.ts'
import type { Doc } from '../src/chat/types.ts'

test('운영 관리는 서버에 지정한 학교 계정 한 명만 사용할 수 있다', () => {
  const admin = 'operator@jmail.ac.kr'
  assert.equal(isOperator(admin, ' Operator@jmail.ac.kr '), true)
  assert.equal(isOperator('student@jmail.ac.kr', admin), false)
  assert.equal(isOperator(admin, undefined), false)
  assert.equal(isOperator(undefined, undefined), false)
  assert.equal(isOperator('', '  '), false)
})

const base: Doc = {
  url: 'https://www.joongbu.ac.kr/board.es?list_no=359824', board: '일반공지',
  title: '2027년도 1학기 고양창의캠퍼스 학생생활관 관생모집 안내',
  date: '2026-11-30', fetchedAt: '2026-12-18',
  text: '신청기간\n합격자발표\n재학생\n2026.11.30.(월)\n~\n2027.02.04.(목)\n17시 이전\n편입생\n추후 일정 공지'
}

test('공지별로 확정된 날짜, 발표 예정, 확인할 수 없는 일정을 구분한다', () => {
  const dates = noticeDates(base)
  assert.equal(dates.재학생, '2027-02-04')
  assert.equal(dates.편입생, null)
  assert.equal(dates[''], '')
  assert.equal(dates.휴학생, '')
  assert.equal(noticeDates({...base,text:'접수 기간: 추후 안내'})[''], null)
  assert.equal(noticeDates({...base,text:'신청 일정: 추후 공지'})[''], null)
  assert.equal(deadlineOf({...base,text:'신청 기간 2027.02.04 ~ 2027.02.01'},''),'')
  assert.equal(deadlineOf({...base,text:'신청 기간 2027.02.01 ~ 2027.02.04, 2027.03.01 ~ 2027.03.04'},''),'')
  assert.equal(noticeDates({...base,text:'합격자 발표: 2027.02.17'})[''], '')
  assert.equal(deadlineOf({...base,poster:'image'},'재학생'), '')
})

test('같은 날 저장한 수정 공지와 새 배포의 캠퍼스 공지를 함께 읽는다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'moru-seed-'))
  try {
    const file = join(dir, 'corpus.json')
    const seed = {builtAt:base.date, docs:[base, {...base,url:base.url+'1',title:'충청국제캠퍼스 생활관'}]}
    const read = corpusReader(file, seed)
    assert.equal(read(),seed)
    writeFileSync(file,JSON.stringify({builtAt:base.date,docs:[{...base,title:'고양창의캠퍼스 생활관 일정 변경'}]}))
    const merged = read()
    assert.deepEqual(merged.docs.map(doc=>doc.title),['고양창의캠퍼스 생활관 일정 변경','충청국제캠퍼스 생활관'])
    assert.equal(read(),merged)
  } finally {
    rmSync(dir,{recursive:true,force:true})
  }
})

test('학년 범위와 학번 범위는 양 끝을 포함하고 전공 표기 차이를 허용한다', () => {
  const profile = {...emptyProfile,grade:'3',cohort:2024,major:'정보보호학전공'}
  const doc = {...base,title:'정보보호학과 2~3학년 23~24학번',text:''}
  const now = Date.parse('2026-12-18')
  assert.deepEqual(recommend([doc],profile,new Set(),now)[0]?.reasons,['정보보호학전공','3학년','24학번'])
  const byBody = {...doc,title:'참여 학생 모집',text:'대상 24학번'}
  assert.deepEqual(recommend([byBody],profile,new Set(),now)[0]?.reasons,['24학번'])
  assert.deepEqual(recommend([doc],{...profile,grade:'4'},new Set(),now),[])
  assert.deepEqual(recommend([doc],{...profile,cohort:2025},new Set(),now),[])
})

test('추천은 학년도와 학년을 구별하고, 명시된 캠퍼스와 대상, 저장 여부, 신청 마감을 확인한다', () => {
  const profile: Profile = {...emptyProfile, campus:'고양창의캠퍼스', group:'재학생', grade:'3', cohort:2024,
    major:'정보보호학전공', interests:['장학금','기숙사']}
  const titles = ['2026학년도 학부생 장학금', '2024학번 이전 정보보호학전공 2~4학년 장학금',
    '2025학번 이후 장학금', '충청국제캠퍼스 장학금', '신입생 장학금', '2학년 장학금',
    '재학생 기숙사 신청', '교내 장학금 신청', '2023~2025학번 재학생 장학금']
  const docs = titles.map((title,i)=>({...base,url:String(i),title,text:i===7?'신청 마감일 2026.12.01':''}))
  const now = Date.parse('2026-12-18')
  const list = recommend(docs, profile, new Set(['6']), now)
  assert.deepEqual(list.map(item=>item.url).sort(), ['0','1','8'])
  assert.deepEqual(list[0].reasons, ['정보보호학전공','장학금','3학년','24학번'])
  assert.deepEqual(recommend(docs,emptyProfile,new Set(),now),[])
  assert.deepEqual(recommend(docs,profile,new Set(),Date.parse('2027-04-01')),[])
  assert.equal(recommend(docs,{...emptyProfile,interests:['장학금']},new Set(),now).length,5)
})

test('비회원과 위기 상담은 기록하지 않고 저장에 실패해도 답변을 유지한다', async () => {
  const recorded: string[] = []
  const handler = createChatRoute(()=>({builtAt:'',docs:[]}), null, undefined, {remember: async (_,question)=>{
    recorded.push(question)
    throw new Error('test DB offline')
  }})
  async function ask(question: string, signedIn: boolean) {
    const req = Object.assign(Readable.from([JSON.stringify({question})]),{method:'POST',url:'/',
      headers:{host:'x',origin:'http://x','content-type':'application/json',authorization:signedIn?'Bearer fixture':undefined}})
    let body = ''
    const res = {writeHead:()=>res,end:(value:string)=>{body=value}}
    await handler(req as never,res as never)
    return JSON.parse(body)
  }
  assert.equal((await ask('휴학',false)).historyFailed,undefined)
  assert.ok((await ask('죽고 싶어',true)).crisis)
  const reply = await ask('기숙사',true)
  assert.ok(reply.historyFailed)
  assert.ok(reply.topic.contacts.length)
  assert.deepEqual(recorded,['기숙사'])
})

test('학번 연도만 사용하고 질문에 나온 학번과 학기, 안내 원문을 우선한다', async () => {
  assert.equal(isCohort(2024), true)
  assert.equal(isCohort(20241234), false)
  const doc = { ...base, board: '학교 안내', title:'수강신청 · 학사안내',
    url:'https://www.joongbu.ac.kr/menu.es?mid=a10305030100',
    text:'수강신청 가능학점\n1~7학기\n수강신청자\n일반학과\n2024학번\n이전\n12~20학점\n+3\n16\n2025학번\n부터\n12~19학점\n간호학과\n8학기\n수강신청자\n일반학과\n2024학번 이전\n6~20학점\n2025학번 부터\n6~19학점\n간호학과' }
  const chat = createChat({ builtAt:base.date, docs:[doc] })
  const query = '수강신청 몇 학점까지 돼?'
  const result = await chat(query, undefined, undefined, '', 2024)
  assert.equal(result.sources[0].url, doc.url)
  assert.match(result.answer!, /2024학번은 12~20학점/)
  assert.match((await chat('그럼 25학번은?', {url:doc.url, question:query}, undefined, '', 2024)).answer!, /2025학번은 12~19학점/)
  assert.match((await chat('25학번 8학기 최대 학점은?', undefined, undefined, '', 2024)).answer!, /6~19학점/)
  assert.match((await chat(query)).answer!, /12~20학점.*12~19학점/)
  assert.doesNotMatch((await chat('계절학기 수강신청 몇 학점까지 돼?')).answer ?? '', /일반학과 1~7학기 기준/)
})

test('학생 구분별 마감일을 읽고 미정인 편입생에게는 재학생 날짜를 주지 않는다', () => {
  assert.equal(deadlineOf({...base,text:'접수기간 2026.12.1(화) 09:00~12.4(금) 18:00'},''),'2026-12-04')
  assert.equal(deadlineOf({...base,text:'신청기간 2026. 9. 28. ~ 10. 30.'},''),'2026-10-30')
  assert.equal(deadlineOf({...base,text:'신청기간 2026.12.28 ~ 1.4'},''),'')
  assert.equal(deadlineOf({...base,text:'신청기간 2026.02.24 ~ 2.30'},''),'')
  assert.equal(deadlineOf(base, '편입생'), '')
  assert.equal(deadlineOf(base, ''), '')
  assert.equal(deadlineOf(base, '재학생'), '2027-02-04')
  assert.equal(daysLeft('2027-02-04', Date.parse('2027-02-03T15:00:00Z')), 0)
  const scholarship = {...base, text:'○ (국가장학금 신청)’26. 11. 24.(화) 9시~’27. 1. 7.(목) 18시\n○ (서류제출)’26. 11. 24.(화) 9시~’27. 1. 14.(목) 18시'}
  assert.equal(deadlineOf(scholarship, ''), '2027-01-07')
  assert.equal(deadlineOf({...base, text:'신청 마감일 2027.02.30'}, ''), '')
})

test('캠퍼스별 생활관 신청 기간과 전화번호를 구분하고 질문에서 지정한 캠퍼스를 우선한다', async () => {
  const chung = {...base, url:base.url+'1', title:base.title.replace('고양창의','충청국제'),
    text:'신 청 기 간\n합 격 자 발 표\n재학생\n2026.11.30.(월)\n~\n2027.02.04.(목)\n17시 이전\n학생생활관 FAX 041)750-6475\n금산군청 041)750-2785\n행정실 041)750-6461'}
  const chat = createChat({builtAt:base.date,docs:[base,chung]})
  const result = await chat('기숙사', undefined, undefined, '재학생', null, '충청국제캠퍼스')
  assert.deepEqual(result.sources.map(s=>s.url),[chung.url])
  assert.deepEqual(result.sources[0].ask.map(a=>a.dial),['041-750-6461'])
  assert.match(result.answer ?? '',/2027\.02\.04/)
  assert.equal(deadlineOf(chung,'재학생'),'2027-02-04')
  assert.equal(result.fallback.dial,'041-750-6500')
  const other = await chat('고양 기숙사',undefined,undefined,'',null,'충청국제캠퍼스')
  assert.deepEqual(other.sources.map(s=>s.url),[base.url])
  const list = recommend([base,chung],{...emptyProfile,campus:'충청국제캠퍼스'},new Set(),Date.parse('2026-12-18'))
  assert.deepEqual(list.map(item=>item.url),[chung.url])
})

test('같은 학기의 생활관 편입생 후속 공지만 연결한다', () => {
  const next = {...base, url:base.url+'1', title:'2027학년도 1학기 고양 생활관 편입생 신청 일정', text:'신청기간 2027.01.12 ~ 2027.01.22'}
  assert.ok(follows(base, next,'편입생'))
  assert.equal(follows(base, next,''), false)
  assert.equal(deadlineOf(next,'재학생'),'')
  assert.equal(follows(base,{...next,title:next.title.replace('고양','충청')},'편입생'),false)
  assert.equal(deadlineOf(next,'편입생'),'2027-01-22')
  for (const title of ['2027년 1학기 기숙사 재학생 신청 일정', '2027년 1학기 편입생 장학금 신청 일정',
    '2027년 2학기 생활관 편입생 신청 일정', '2027년 1학기 생활관 편입생 환불 신청 일정']) {
    assert.equal(follows(base,{...next,title},'편입생'),false, title)
  }
})

test('실제 전과 승인 일정 변경에서 복학생과 재학생을 구분한다', () => {
  const notice = {...base, board:'학사공지', title:'2026-2학기 전과(복학생) 신청 접수 안내', date:'2026-05-29',
    text:'￭ 재학생\n신청/제출\n2026.06.01.(월) 10시 ~ 2026.06.10.(수) 16시\n승인공지\n2026.07.03.(금) 14시 홈페이지 공지예정\n￭ 복학생\n신청/제출\n2026.07.20.(월) 10시 ~ 2026.07.24.(금) 16시\n승인공지\n2026.08.14.(금) 14시 홈페이지 공지예정'}
  const change = {...notice,url:base.url+'2', date:'2026-07-03', title:'2026-2학기 전과신청 승인 안내 일정 변경 안내',
    text:'[기존] 2026.07.03.(금) 14시\n[변경] 2026.07.09.(목) 12시'}
  assert.equal(deadlineOf(notice,'복학생'),'2026-07-24')
  assert.equal(deadlineOf(notice,''),'')
  assert.equal(follows(notice, change,'재학생'),true)
  assert.equal(follows(notice, change,'복학생'),false)
  assert.match(changeSummary(change,'',''), /07\.09.*12시/)
  assert.equal(deadlineOf(change,''),'')
})

test('새 게시물과 구독 중인 기존 글을 함께 갱신하고 잘못된 파일은 무시한다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'moru-corpus-'))
  const file = join(dir,'corpus.json')
  const read = corpusReader(file)
  const url = 'https://www.joongbu.ac.kr/board.es?mid=a10301000000&bid=0007&act=view&list_no=123'
  const view = readFileSync('tests/fixtures/school-view.html','utf8')
  const list = readFileSync('tests/fixtures/school-list.html','utf8')
  try {
    writeFileSync(file, JSON.stringify({builtAt:'',docs:[{...base,url}]}))
    const original = read()
    await refreshNotices(file,read,new Set([url,'https://other.invalid/']),async path=>{
      assert.ok(path.startsWith('/board.es?'))
      if (path.includes('act=view')) return view
      return path.includes('bid=0007&nPage=1') ? list : ''
    })
    const current = read()
    assert.notEqual(original,current)
    assert.ok(current.docs.length > 1)
    assert.match(current.docs.find(d=>d.url===url)!.title,/성적공시/)
    writeFileSync(file,'{')
    assert.equal(read(),current)
  } finally { rmSync(dir,{recursive:true}) }
})

test('구독 없이 네 게시판을 조회하고 새 글을 다음 검색에 반영한다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'moru-updates-'))
  const file = join(dir,'corpus.json')
  const read = corpusReader(file)
  const view = readFileSync('tests/fixtures/school-view.html','utf8')
  const list = readFileSync('tests/fixtures/school-list.html','utf8')
  try {
    writeFileSync(file, JSON.stringify({builtAt:'',docs:[base]}))
    const report = await refreshNotices(file,read,new Set(),async path =>
      path.includes('act=view') ? view : path.includes('nPage=1') ? list : '')
    assert.equal(report.boards,4)
    assert.equal(report.complete,true)
    assert.ok(report.updated > 0)
    assert.equal(read().docs.length,report.updated + 1)
    const repeat = await refreshNotices(file,read,new Set(),async path => {
      assert.ok(path.includes('nPage=1'))
      return list
    })
    assert.equal(repeat.complete,true)
    assert.equal(repeat.checked,0)
    const rotated = await refreshNotices(file,read,new Set(),async path =>
      path.includes('act=view') ? view : list,Date.now()+110000)
    assert.equal(rotated.checked,4)
    assert.equal(rotated.updated,0)
    const previous = read()
    const failed = await refreshNotices(file,read,new Set(),async () => '<html>maintenance</html>')
    assert.equal(failed.complete,false)
    assert.equal(failed.failures,4)
    assert.equal(read(),previous)
    const timeout = await refreshNotices(file,read,new Set(),async () => assert.fail('no budget'),Date.now())
    assert.equal(timeout.complete,false)
    assert.equal(timeout.failures,0)
    assert.equal(read(),previous)
  } finally { rmSync(dir,{recursive:true}) }
})

test('고정 공지만 익숙해도 다음 페이지의 새 공지를 찾고, 구독한 글은 제목이 같아도 다시 읽는다', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'moru-paging-'))
  const file = join(dir,'corpus.json')
  const read = corpusReader(file)
  const view = readFileSync('tests/fixtures/school-view.html','utf8')
  const prefix = 'https://www.joongbu.ac.kr/board.es?mid=a10301000000&bid=0007&act=view&list_no='
  const row = (id:number) => `<ul class="${id === 1 ? 'notice' : ''}"><li><a href="?list_no=${id}" title="공지 ${id}"></a></li><li>2026/12/14</li></ul>`
  try {
    writeFileSync(file,JSON.stringify({builtAt:'',docs:[{...base,url:prefix+'1',title:'공지 1'}]}))
    const load = async (path:string) => {
      if (path.includes('act=view')) {
        if (path.endsWith('list_no=2')) return view
        return '<div class="title">에몬스장학생 모집</div><div class="date"><strong>날짜</strong><span>2026/12/14</span></div><div class="tb_contents"><img src="poster.png"></div>'
      }
      if (!path.includes('bid=0007')) return row(4)
      if (path.endsWith('nPage=1')) return row(1)+row(3)
      if (path.endsWith('nPage=2')) return row(1)+row(2)
      return ''
    }
    await refreshNotices(file,read,new Set(),load)
    const poster = await createChat(read())('에몬스장학생')
    assert.equal(poster.sources[0]?.title,'에몬스장학생 모집')
    assert.match(poster.answer!, /이미지.*원문/)
    assert.doesNotMatch(poster.answer!, /2026/)
    const saved = () => read().docs.find(d=>d.url===prefix+'2')
    const notice = saved()
    assert.ok(notice)
    const result = await createChat(read())(notice.title)
    assert.ok(result.sources.some(source => source.url === notice.url))
    const changed = await refreshNotices(file,read,new Set([prefix+'2']),async path =>
      (await load(path)).replace('class="tb_contents">','class="tb_contents">수정된 본문'))
    assert.equal(changed.checked,1)
    assert.equal(changed.updated,1)
    assert.match(saved()!.text,/수정된 본문/)
  } finally { rmSync(dir,{recursive:true}) }
})

test('신청 마감일이 지난 공지는 답변 첫 줄에서 알리고 맞춤 추천에서 제외한다', async()=>{
  const doc={...base,title:'고양창의캠퍼스 장학금 신청 안내',text:'장학금 신청 기간 2020.01.01 ~ 2020.01.31'}
  const reply=await createChat({docs:[doc],builtAt:doc.date})('장학금 신청 기간')
  assert.match(reply.answer ?? '',/^이 공지의 신청 기간은 2020-01-31에 끝났어요/)
  const profile={...emptyProfile,interests:['장학금' as const]}
  assert.deepEqual(recommend([doc],profile,new Set(),Date.parse('2026-12-01')),[])
  assert.deepEqual(recommend([{...doc,text:'장학금'}],profile,new Set(),Date.parse('2026-11-01')),[])
})
