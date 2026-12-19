import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createChat } from '../server/chat.ts'
import type { Doc } from '../src/chat/types.ts'

const leave: Doc = {
  title: '2026-1학기 휴학 신청 안내', board: '학사공지',
  date: '2026-02-03', fetchedAt: '2026-12-18', url: '/board.es?list_no=1',
  text: [
    '1. 신청 기간', '일반휴학(가사, 질병): 2026.02.23.(월) 오전 10시 ~ 02.27.(금) 오후 4시 까지',
    '입대휴학: 상시', '2. 신청 방법', '휴학원 입력 및 출력',
  ].join('\n'),
}

const model = { classify: async () => undefined, answer: async () => '다른 행을 읽은 모델 답변' }

test('휴학 종류에 맞는 기간을 보존하고 일반휴학과 입대휴학을 섞지 않는다', async () => {
  const chat = createChat({ builtAt:'', docs:[leave] }, undefined, model)
  for (const q of ['입대휴학 신청 기간은 언제야?', '입대 휴학은?', '군휴학 신청 기간']) {
    const reply = await chat(q)
    assert.match(reply.answer!, /2026-1학기.*입대휴학.*상시/s)
    assert.doesNotMatch(reply.answer!, /일반휴학|02\.23/)
    assert.equal(reply.generated, false)
  }
  const result = await chat('일반휴학 기간')
  assert.match(result.answer!, /일반휴학.*2026\.02\.23.*02\.27.*오후 4시/)
  assert.doesNotMatch(result.answer!, /상시/)
  assert.match((await chat('휴학 신청 기간 알려줘')).answer!, /일반휴학.*입대휴학.*상시/s)
})

test('입대휴학 기간이 빠지면 일반휴학 일정을 대신 보여 주지 않는다', async () => {
  const partial = { ...leave, text: leave.text.replace('입대휴학: 상시', '입대휴학: 별도 공지') }
  const chat = createChat({ builtAt:'', docs:[partial] })
  const result = await chat('입대휴학은?')
  assert.match(result.answer!, /입대휴학.*원문/s)
  assert.doesNotMatch(result.answer!, /02\.23/)
})

const change: Doc = {
  title:'2026-2학기 전과신청 승인 안내 일정 변경 안내', board:'학사공지',
  date:'2026-07-03', fetchedAt:'2026-12-18', url:'/board.es?list_no=2',
  text:'2026-2학기 전과신청에 대한 승인 일정 변경\n[기존] 2026.07.03.(금) 14시\n[변경] 2026.07.09.(목) 12시\n일정 변경에 따른 양해 부탁드립니다.',
}

test('전과 승인 변경 질문에는 새 일시를 먼저 보여 주고 다른 학기의 접수 안내를 섞지 않는다', async () => {
  const next = {...change, url:'/board.es?list_no=3', title:'2027-1학기 전과 승인 신청 접수 안내', date:'2026-12-01', text:'전과 승인 신청 기간 2026.12.10.'}
  const chat = createChat({builtAt:'', docs:[next, change]}, undefined, model)
  for (const q of ['2026년 2학기 전과 승인 발표 일정이 바뀌었나요?', '전과 승인 일정 변경 알려줘']) {
    const reply = await chat(q)
    assert.equal(reply.sources[0].url, change.url)
    assert.match(reply.answer!, /2026\.07\.09.*12시.*2026\.07\.03.*14시/s)
    assert.doesNotMatch(reply.answer!, /양해/)
    assert.equal(reply.generated, false)
  }
  assert.doesNotMatch((await chat('2027년 1학기 전과 승인 일정 변경 알려줘')).answer ?? '', /2026\.07\.09/)
})

test('변경 후 시각이 불명확하면 기존 날짜로 답하지 않는다', async () => {
  const doc = {...change, text: '[기존] 2026.07.03.(금) 14시\n[변경] 추후 공지\n일정 변경에 따른 양해 부탁드립니다.'}
  const reply = await createChat({builtAt:'', docs:[doc]})('전과 승인 일정 변경 알려줘')
  assert.match(reply.answer!, /원문/)
  assert.doesNotMatch(reply.answer!, /2026\.07\.03|양해/)
})
