// 실제 의미 모델로 돌려 말한 질문과 학교와 무관한 질문을 잰다. 모델(118MB)은 처음 한 번 내려받고, 못 받으면 이 검사를 건너뛴다.
import test from 'node:test'
import assert from 'node:assert/strict'
import questions from './fixtures/chat-questions.json' with { type: 'json' }
import { createChat } from '../server/chat.ts'
import { embed } from '../server/embed.ts'

// 임계값(match.ts SEMANTIC)을 정할 때 쓴 무관한 질문이다. 회귀 검사로 남긴다.
const offTopic = ['오늘 점심 뭐 먹지', '내일 날씨 어때', '주말에 볼 영화 추천해줘', '근처 맛집 알려줘', '너 이름이 뭐야', '1 더하기 1은?',
  '노래 추천해줘', '어제 축구 누가 이겼어', '고양시 인구가 몇 명이야', '강아지 키우고 싶어', '안녕', '고마워']

test('의미 매칭: 돌려 말한 질문을 틀린 주제로 정하지 않고, 직접 표현은 그대로, 무관한 질문엔 주제를 붙이지 않는다', async t => {
  try { await embed(['확인'], 'query') } catch { t.skip('의미 모델을 불러오지 못함'); return }
  const chat = createChat({ builtAt: '', docs: [] }, embed)
  let decided = 0, asked = 0
  for (const q of questions.filter(q => q.kind === 'paraphrase')) {
    const { topic } = await chat(q.question)
    if (topic.state === 'decided') { assert.equal(topic.id, q.topic, q.question); decided++ }
    if (topic.state === 'ambiguous' && topic.options.some(o => o.id === q.topic)) asked++
  }
  t.diagnostic(`돌려 말한 질문: 바로 맞힘 ${decided}/17, 되묻기에 정답 포함 ${asked}/17`)
  for (const q of questions.filter(q => q.kind === 'direct')) {
    const { topic } = await chat(q.question)
    assert.ok(topic.state === 'decided' && topic.id === q.topic, q.question)
  }
  for (const q of offTopic) assert.equal((await chat(q)).topic.state, 'none', q)
})
