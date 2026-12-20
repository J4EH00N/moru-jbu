// 수집한 자료 묶음의 조각마다 e5 벡터를 붙인다. npm run crawl 끝에 돌고, npm run embed로 따로 돌릴 수도 있다.
import { readFileSync, writeFileSync } from 'node:fs'
import { embed } from '../server/embed.ts'
import { chunk } from '../src/chat/search/rank.ts'
import type { Corpus } from '../src/chat/types.ts'

const file = process.argv[2] ?? 'server/chat/corpus.json'
const corpus = JSON.parse(readFileSync(file, 'utf8')) as Corpus
const started = Date.now()
for (const [i, doc] of corpus.docs.entries()) {
  // 제목을 조각 앞에 붙여 조각만 봐서는 모르는 맥락을 준다.
  const vectors = await embed(chunk(doc.text).map(text => `${doc.title}\n${text}`), 'passage')
  doc.vectors = vectors.map(v => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64'))
  if (i % 100 === 0) console.log(`벡터 ${i}/${corpus.docs.length}`)
}
writeFileSync(file, JSON.stringify(corpus))
console.log(`문서 ${corpus.docs.length}건 벡터 저장: ${file} (${Math.round((Date.now() - started) / 1000)}초)`)
