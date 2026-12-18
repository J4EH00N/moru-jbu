import test from 'node:test'
import assert from 'node:assert/strict'
import { checkedAnswer, createLocalModel, type LocalModel } from '../server/local-model.ts'
import { createChat } from '../server/chat.ts'
import fixture from './fixtures/chat-corpus.json' with { type: 'json' }

test('근거 밖 날짜, 행 번호, 전화번호, 제한 조건 누락을 거른다', () => {
  const lines = ['접수 2026.11.30. ~ 2027.02.04. 17시 이전']
  const check = (answer: string, refs = [1]) => checkedAnswer({ answer, refs }, lines)
  assert.ok(check('2027년 2월 4일 17시 이전까지 신청하세요.'))
  assert.equal(check('2027년 11월 30일 17시 이전까지입니다.'), undefined)
  assert.equal(check('2027년 2월 4일에 마감합니다.'), undefined)
  assert.equal(check('전화 031-8075-1000, 17시 이전'), undefined)
  assert.equal(check('17시 이전까지입니다.', [2]), undefined)
  assert.equal(check('17시 이전까지입니다.', []), undefined)
})

test('Ollama는 로컬로만 요청하고 JSON 형식과 근거를 확인한다', async () => {
  const model = createLocalModel(undefined, async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:11434/api/chat')
    const body = JSON.parse(String(init?.body))
    assert.equal(body.model, 'qwen3.5:4b')
    assert.equal(body.think, false)
    assert.equal(init?.redirect, 'error')
    return Response.json({ message: { content: JSON.stringify({refs:[1],answer:'입대휴학은 상시 신청할 수 있어요.'}) } })
  })
  const doc = { ...fixture.docs[0], text: '입대휴학: 상시' }
  assert.equal(await model.answer('언제?', doc, '휴학'), '입대휴학은 상시 신청할 수 있어요.')
})

test('짧은 후속 질문은 직전 공지를 사용하고 새 질문에는 맥락을 넘기지 않는다', async () => {
  const model: LocalModel = {
    classify: async () => undefined,
    answer: async (q, doc, previous) => [q, doc.url, previous].join('|'),
  }
  const ask = createChat(fixture, undefined, model)
  const prior = { question: '기숙사', url: fixture.docs[0].url, topic: 'dorm' }
  assert.equal((await ask('언제까지야?', prior)).answer, '언제까지야?|' + prior.url + '|기숙사')
  assert.equal((await ask('휴학', prior)).answer, '휴학|' + fixture.docs[3].url + '|')
  assert.equal((await ask('언제까지야?', {...prior, url:'https://example.com/'})).generated, false)
})

test('모델 오류 시 기존 공지 답변을 유지하고 연락처와 위기 안내는 생성하지 않는다', async () => {
  let calls = 0
  const offline = async () => { calls++; throw Error('offline') }
  const ask = createChat(fixture, undefined, { classify: offline, answer: offline })
  const fallback = await ask('기숙사')
  assert.match(fallback.answer!, /2027\.02\.04/)
  assert.equal(fallback.generated, false)
  await ask('죽고 싶어')
  await ask('기숙사 전화번호')
  await ask('대출')
  assert.equal(calls, 1)
})

test('의미 검색이 놓친 학교 질문은 모델로 분류해 해당 주제의 공지를 검색한다', async () => {
  const ask = createChat(fixture, undefined, { classify: async () => 'leave', answer: async () => undefined })
  const result = await ask('학교 잠깐 쉬고 싶어요')
  assert.equal(result.topic.state === 'decided' && result.topic.id, 'leave')
  assert.equal(result.sources[0].title, '휴학 신청 안내')
})
