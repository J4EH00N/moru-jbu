import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import contactList from '../src/chat/data/contacts.json' with { type: 'json' }
import topicData from '../src/chat/data/topics.json' with { type: 'json' }
import type { Contact, Corpus, TopicData } from '../src/chat/types.ts'

const contacts = contactList as Contact[]
const data = topicData as TopicData
const ids = new Set(contacts.map(c => c.id))
const CONTACT_PAGE = 'https://www.joongbu.ac.kr/menu.es?mid=a10108020100'

test('연락처 id는 겹치지 않고 출처, 확인일, 번호 형식이 맞다', () => {
  assert.equal(ids.size, contacts.length)
  for (const c of contacts) {
    assert.match(c.source, /^https:\/\//, c.id)
    assert.match(c.checkedAt, /^\d{4}-\d{2}-\d{2}$/, c.id)
    assert.match(c.phone, /^(031-8075-|041-750-)\d|^109$/, c.id)
    assert.ok(c.phone.startsWith(c.dial), c.id)
  }
})

test('각 캠퍼스 연락처는 수집한 학교 원문과 일치한다', t => {
  if (!existsSync(new URL('../server/chat/corpus.json', import.meta.url))) {
    t.skip('학교 원문 대조는 npm run crawl 후 실행')
    return
  }
  const corpus = JSON.parse(readFileSync(new URL('../server/chat/corpus.json', import.meta.url), 'utf8')) as Corpus
  const page = corpus.docs.find(d => d.url === CONTACT_PAGE)
  assert.ok(page, '자료 묶음에 연락처 페이지가 없다. npm run crawl을 먼저 돌린다')
  for (const c of contacts.filter(c => c.campus !== 'national')) {
    const source = corpus.docs.find(d => d.url === c.source)
    assert.ok(source?.text.includes(c.phone), c.id + ' ' + c.phone)
  }
})

test('주제 연락처는 표에 있고 최대 2개, 확인된 주제는 근거와 연락처가 있다', () => {
  for (const t of data.topics) {
    assert.ok(t.contacts.length <= 2 && t.contacts.every(id => ids.has(id)), t.id)
    if (t.verified) assert.ok(t.evidence.length > 0 && t.contacts.length > 0, t.id)
  }
  assert.ok(data.crisis.contacts.every(id => ids.has(id)))
  assert.ok(ids.has('main-line'))
})
