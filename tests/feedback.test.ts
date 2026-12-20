import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { createChatRoute } from '../server/chat.ts'
import { createFeedback } from '../server/feedback.ts'
import fixture from './fixtures/chat-corpus.json' with {type:'json'}

function post(data: object, origin = 'http://x') {
  return Object.assign(Readable.from([JSON.stringify(data)]), {
    method:'POST', url:'/', headers:{host:'x',origin,'content-type':'application/json'},
  }) as never
}

test('발급한 답변만 평가할 수 있고 기록 저장과 무관하게 공개된 맥락만 전달한다', async () => {
  const saved: unknown[] = []
  const feedback = createFeedback(async (id, context, vote) => { saved.push({id,context,vote}) })
  const chat = createChatRoute(() => fixture, null, undefined, {feedback})
  let status = 0, body = ''
  const res = {
    writeHead: (s: number) => { status = s; return res },
    end: (value: string) => { body = value },
  }
  await chat(post({question:'기숙사'}), res as never)
  const {feedbackId:id, answer} = JSON.parse(body)
  assert.ok(id && answer)
  for (const payload of [{id,rating:'up'}, {id,rating:'down',reason:'schedule',note:'  마감일 확인  '},{id,rating:null}]) {
    await feedback.handle(post({...payload,question:'비공개 질문',owner:'계정 이름',source_url:'임의 링크'}),res as never)
    assert.equal(status,204)
  }
  assert.equal(saved.length,3)
  assert.doesNotMatch(JSON.stringify(saved), /비공개 질문|계정 이름|임의 링크/)
  const entry = JSON.parse(JSON.stringify(saved[1]))
  assert.equal(entry.context.url,fixture.docs[0].url)
  assert.equal(entry.vote.note,'마감일 확인')
  assert.equal(entry.context.answer,undefined)
  assert.equal(entry.context.question,undefined)
  await chat(post({question:'죽고 싶어'}),res as never)
  assert.ok(JSON.parse(body).crisis)
  assert.equal(JSON.parse(body).feedbackId,undefined)

  for (const payload of [{id, rating:'down'}, {id, rating:'down',reason:'bad'}, {id, rating:'down',reason:'other',note:'가'.repeat(201)}]) {
    await feedback.handle(post(payload),res as never)
    assert.equal(status,400)
  }
  await feedback.handle(post({id:'test',rating:'up'}),res as never)
  assert.equal(status,410)
  await feedback.handle(post({id,rating:'up'},'http://other'),res as never)
  assert.equal(status,403)
  assert.equal(saved.length,3)
})

test('심사용 체험도 같은 공지를 검색하지만 회원 기록, 평가, 질문 집계는 남기지 않는다', async () => {
  const writes: string[] = []
  const chat = createChatRoute(() => fixture, null, undefined, {
    remember: async () => { writes.push('history'); return true },
    feedback: {offer: () => { writes.push('feedback'); return 'id' }},
    countQuestion: async () => { writes.push('count') },
  })
  let body = ''
  const res = {writeHead:()=>{},end:(text:string)=>{body=text}}
  for (const demo of [true, false]) {
    const req = post({question:'기숙사',demo})
    Object.assign((req as {headers:object}).headers, {authorization:'test'})
    await chat(req, res as never)
    const result = JSON.parse(body)
    assert.equal(result.sources[0].url,fixture.docs[0].url)
    assert.equal(result.feedbackId,demo ? undefined : 'id')
    assert.deepEqual(writes,demo ? [] : ['feedback','history','count'])
  }
})

test('정상 답변만 주제로 집계하고 해당 질문을 직접 공유한 경우에만 의견에 포함한다', async () => {
  const topics:string[] = []
  const votes:unknown[] = []
  const feedback = createFeedback(async (_, __, vote) => { votes.push(vote) })
  const chat = createChatRoute(() => fixture, null, undefined, {
    feedback, countQuestion: async topic => { topics.push(topic) },
  })
  let status = 0, body = ''
  const res = {writeHead:(s:number)=>{status=s;return res},end:(text:string)=>{body=text}}
  await chat(post({question:' '}),res as never)
  assert.equal(status,400)
  const question = '기숙사 신청 언제야?'
  await chat(post({question}),res as never)
  const {feedbackId:id} = JSON.parse(body)
  const vote = {rating:'down',reason:'schedule',note:''}
  await feedback.handle(post({id,...vote,question}),res as never)
  await feedback.handle(post({id,...vote,shareQuestion:true,question:'다른 질문'}),res as never)
  assert.equal(status,400)
  await feedback.handle(post({id,...vote,shareQuestion:true,question}),res as never)
  assert.equal(status,204)
  await feedback.handle(post({id,...vote,shareQuestion:false,question}),res as never)
  assert.deepEqual(votes,[vote,{...vote,sharedQuestion:question},vote])
  await chat(post({question:'죽고 싶어'}),res as never)
  assert.equal(JSON.parse(body).feedbackId,undefined)
  assert.deepEqual(topics,['기숙사','기타'])
})
