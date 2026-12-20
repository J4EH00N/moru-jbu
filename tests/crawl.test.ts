import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { htmlToText, parseList, parseMenu, parseView, skipTitle } from '../scripts/crawl-school.ts'

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')

test('목록에서 글 번호, 제목, 작성부서, 날짜를 읽는다', () => {
  const rows = parseList(fixture('school-list.html'))
  assert.ok(rows.length >= 5)
  assert.deepEqual(rows[0], { pinned: false, listNo: '360504', title: '2026-2학기 성적공시 및 성적확정 안내', dept: '교무과', date: '2026-12-14' })
})

test('목록 맨 위 고정 공지도 읽는다', () => {
  const pinned = '<div id="listView"><ul class="notice"><li class="W8 m-hidden"><i class="icon-notice">공지</i></li><li>전체</li>' +
    '<li class="title"><strong><a href="/board.es?mid=a10504010000&bid=0023&act=view&list_no=355956&nPage=1" onclick="goView(\'355956\'); return false;" ' +
    'title="통합로그인(SSO) 비밀번호 3개월 주기 의무 변경 정책 시행 안내">통합로그인(SSO)</a></strong></li>' +
    '<li class="W13 nowrap m-br" aria-title="작성부서">최고관리자</li><li class="W13 m-br">2026/09/30</li></ul></div>'
  assert.deepEqual(parseList(pinned), [{ pinned: true, listNo: '355956', title: '통합로그인(SSO) 비밀번호 3개월 주기 의무 변경 정책 시행 안내', dept: '최고관리자', date: '2026-09-30' }])
})

test('글 보기는 tb_contents 본문만 쓰고 메뉴와 이전글은 버린다', () => {
  const view = parseView(fixture('school-view.html'))
  assert.equal(view.title, '2026-2학기 성적공시 및 성적확정 안내')
  assert.equal(view.dept, '교무과')
  assert.equal(view.date, '2026-12-14')
  assert.match(view.text, /성적 처리/)
  assert.ok(!view.text.includes('Chungcheong Campus'))
  assert.ok(!view.text.includes('이전글'))
})

test('안내 페이지는 본문과 담당부서, 최근 업데이트를 읽는다', () => {
  const page = parseMenu(fixture('school-menu.html'))
  assert.match(page.title, /^학적변동/)
  assert.match(page.text, /휴학/)
  assert.equal(page.dept, '교무과')
  assert.equal(page.date, '2020-02-20')
  assert.match(page.text, /담당부서 교무과 041-750-6794/)
  assert.ok(!page.text.includes('Chungcheong Campus'))
})

test('학생 이름이 실릴 수 있는 글은 건너뛴다', () => {
  for (const title of ['2027 장학생 선발 결과 안내', '합격자 발표', '수상자 명단', '캡스톤 경진대회 시상식']) assert.equal(skipTitle(title), true, title)
  assert.equal(skipTitle('2027년 1학기 국가장학금 1차 신청 안내'), false)
})

test('두 캠퍼스 공지를 모두 수집하고 명단은 제외한다', () => {
  assert.equal(skipTitle('[취업ㆍ창업지원센터-충청국제] 2026 취업캠프 안내'), false)
  assert.equal(skipTitle('충청국제캠퍼스 합격자 명단'), true)
  assert.equal(skipTitle('[취업ㆍ창업지원센터-고양창의] 2026 취업캠프 안내'), false)
  assert.equal(skipTitle('고양·충청 캠퍼스 공통 안전교육 안내'), false)
})

test('HTML을 글로 바꿀 때 줄바꿈과 엔티티를 살린다', () => {
  assert.equal(htmlToText('<p>가&nbsp;나</p><br/><p>다 &amp; 라</p><script>x</script>'), '가 나\n다 & 라')
  assert.equal(htmlToText('&bull;수강 &rarr; 031-8075-1273&sim;4 &ldquo;신청&rdquo;'), '•수강 → 031-8075-1273~4 “신청”')
})
