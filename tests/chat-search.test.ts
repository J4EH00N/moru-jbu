import test from 'node:test'
import assert from 'node:assert/strict'
import { askLines, bigrams, buildIndex, chunk, search } from '../src/chat/search/rank.ts'

const doc = (url: string, title: string, text: string) => ({ url, title, date: '2026-12-01', fetchedAt: '2026-12-18', text })
const notice = (id: string, title: string, text: string, date: string) =>
  ({ url: `https://x/board.es?list_no=${id}`, title, date, board: '학사공지', fetchedAt: '2026-12-18', text })

test('바이그램은 단어 안에서만 만들고 한 글자 단어는 그대로 둔다', () => {
  assert.deepEqual(bigrams('기숙사 입사'), ['기숙', '숙사', '입사'])
  assert.deepEqual(bigrams('A 학'), ['a', '학'])
})

test('긴 본문은 600자 이하 조각으로 나눈다', () => {
  const parts = chunk('가나다라 '.repeat(400))
  assert.ok(parts.length >= 3)
  assert.ok(parts.every(p => p.length <= 600))
})

test('BM25는 질문 낱말이 많이 나온 문서를 먼저 주고 없는 문서는 뺀다', () => {
  const index = buildIndex([
    doc('a', '공지 1', '장학금 신청 장학금 서류 장학금 일정'),
    doc('b', '공지 2', '장학금 신청 일정 안내'),
    doc('c', '공지 3', '기숙사 입사 안내'),
  ])
  assert.deepEqual(search(index, '장학금').map(s => s.url), ['a', 'b'])
})

test('제목에서 맞으면 본문보다 무겁다', () => {
  const index = buildIndex([
    doc('body', '학사 안내', '이번 학기 휴학 신청 기간 안내입니다'),
    doc('title', '휴학 신청 안내', '이번 학기 신청 기간 안내입니다'),
  ])
  assert.equal(search(index, '휴학')[0].url, 'title')
})

test('같은 문서의 조각은 하나만 남기고 발췌에 질문 낱말이 들어간다', () => {
  const long = '등록금 납부 안내. ' + '기타 내용 '.repeat(150) + '등록금 분할 납부.'
  const index = buildIndex([doc('long', '공지 1', long), doc('other', '공지 2', '등록금 고지서')])
  assert.equal(index.entries.length, 3)
  const found = search(index, '등록금')
  assert.deepEqual(found.map(s => s.url).sort(), ['long', 'other'])
  assert.ok(found.every(s => s.excerpt.includes('등록금')))
})

test('관련도가 같으면 최근 공지를 먼저 준다', () => {
  const index = buildIndex([
    notice('old', '1학기 수강신청 안내', '수강신청 기간 안내', '2025-12-20'),
    notice('new', '2학기 수강신청 안내', '수강신청 기간 안내', '2026-12-10'),
  ])
  assert.deepEqual(search(index, '수강신청').map(s => s.url), ['https://x/board.es?list_no=new', 'https://x/board.es?list_no=old'])
})

test('안내 페이지는 오래돼도 날짜 때문에 밀리지 않는다', () => {
  const index = buildIndex([
    notice('old', '1학기 휴학 안내', '휴학 신청 방법', '2025-12-20'),
    notice('new', '기숙사 공지', '기숙사 입사', '2026-12-10'),
    { url: 'https://x/menu.es?mid=1', title: '2학기 휴학 안내', date: '2020-02-20', board: '학교 안내', fetchedAt: '2026-12-18', text: '휴학 신청 방법' },
  ])
  assert.deepEqual(search(index, '휴학').map(s => s.url), ['https://x/menu.es?mid=1', 'https://x/board.es?list_no=old'])
})

test('결과에 게시판 이름과 공지 속 고양 문의 줄을 붙인다', () => {
  const text = '장학금 신청 안내\n문의처\n가. 학생복지과(충청) : 041-750-6621\n나. 학생복지과 : 031-8075-1023\n다. 학부행정실 : 031)8075-1031\n라. 교무과 : 031-8075-1025'
  const [found] = search({...buildIndex([notice('a', '장학금 안내', text, '2026-12-01')]), campus:'고양창의캠퍼스'}, '장학금')
  assert.equal(found.board, '학사공지')
  assert.deepEqual(found.ask, [
    { text: '학생복지과 : 031-8075-1023', dial: '031-8075-1023' },
    { text: '학부행정실 : 031-8075-1031', dial: '031-8075-1031' },
  ])
})

test('공지 속 문의 줄은 캠퍼스에 맞게, 길면 번호 근처만 남기고, 안내 페이지에는 붙이지 않는다', () => {
  assert.deepEqual(askLines('문의: 041-750-6555', '고양창의캠퍼스'), [])
  const [line] = askLines('자세한 사항은 '.repeat(10) + '교무과(031-8075-1025)로 문의 바랍니다')
  assert.ok(line.text.length <= 81 && line.text.includes('교무과(031-8075-1025)'), line.text)
  assert.equal(line.dial, '031-8075-1025')
  const page = { url: 'https://x/menu.es?mid=2', title: '교내연락처', date: '2020-02-20', fetchedAt: '2026-12-18', text: '총장실 031-8075-1001' }
  assert.deepEqual(search(buildIndex([page]), '연락처')[0].ask, [])
})

test('같은 제목으로 다시 올린 공지는 하나만 보여 준다', () => {
  const index = buildIndex([doc('first', '등록금 납부 안내', '등록금 납부 기간'), doc('again', '등록금 납부 안내', '등록금 납부 기간 재안내')])
  assert.equal(search(index, '등록금').length, 1)
})

test('팩스는 전화 목록에서 제외하고 범위 번호는 처음 번호만 안내한다', () => {
  const lines = '학생생활관 FAX 031)8075-1277\n10. 문의사항 : 학생생활관 행정실 ☎ 031)8075-1273~6\n팩스 : 031-8075-1030'
  assert.deepEqual(askLines(lines), [{ text: '학생생활관 행정실 031-8075-1273', dial: '031-8075-1273' }])
  assert.deepEqual(askLines('팩스\n031-8075-1277'), [])
  assert.deepEqual(askLines('전화 031-8075-1273 / FAX 031-8075-1277').map(a => a.dial), ['031-8075-1273'])
  assert.deepEqual(askLines('팩스 송부 후 확인전화 필수(031-8075-1023)').map(a => a.dial), ['031-8075-1023'])
})

test('공고의 장식 문구를 지우고 날짜와 금액을 유지한다', () => {
  const [item] = search(buildIndex([notice('1', '신청', '< 공 고 >\n*** 아 래 ***\n★ 신청 기간 2027.02.04. 17시 이전, 14,000원', '2026-11-01')]), '신청')
  assert.equal(item.excerpt, '신청 기간 2027.02.04. 17시 이전, 14,000원')
})
