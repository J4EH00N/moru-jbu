// 학교 자료 묶음 검색. 형태소 분석기 없이 글자 두 개씩 끊은 조각(바이그램)으로 BM25 점수를 내고, 벡터가 있으면 의미 순위와 합친다.
// ponytail: 질문마다 모든 조각을 훑는다(지금 1,013개). 수만 개를 넘어 느려지면 역색인이나 벡터 색인을 검토한다.
import type { Ask, Doc, Source } from './types.ts'

const K1 = 1.2
const B = 0.75
const YEAR = 365 * 86400000
const isNotice = (doc: Doc) => doc.url.includes('/board.es')

export function bigrams(text: string): string[] {
  const out: string[] = []
  for (const word of text.normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    const chars = Array.from(word)
    if (chars.length === 1) out.push(chars[0])
    for (let i = 0; i + 1 < chars.length; i++) out.push(chars[i] + chars[i + 1])
  }
  return out
}

// 약 600자 단위로 자른다. 가능하면 줄바꿈이나 공백에서 끊는다.
export function chunk(text: string, size = 600): string[] {
  const parts: string[] = []
  let rest = text.trim()
  while (rest.length > size) {
    const cut = Math.max(rest.lastIndexOf('\n', size), rest.lastIndexOf(' ', size))
    const at = cut > size / 2 ? cut : size
    parts.push(rest.slice(0, at).trim())
    rest = rest.slice(at).trim()
  }
  if (rest) parts.push(rest)
  return parts
}

// fresh: 관련도에 곱하는 날짜 가중. 공지는 자료 묶음의 가장 최근 공지보다 1년 오래되면 0.8배까지 낮추고 안내 페이지는 1배다.
// ponytail: 직선 감소 하나뿐이다. 학기 단위로 끊어야 할 일이 생기면 그때 바꾼다.
type Entry = { doc: Doc; text: string; tf: Map<string, number>; length: number; fresh: number }
export type Index = { entries: Entry[]; df: Map<string, number>; average: number }

export function buildIndex(docs: Doc[]): Index {
  const entries: Entry[] = []
  const df = new Map<string, number>()
  const newest = Math.max(0, ...docs.filter(isNotice).map(d => Date.parse(d.date) || 0))
  for (const doc of docs) {
    const time = Date.parse(doc.date)
    const fresh = isNotice(doc) && time ? 1 - 0.2 * Math.min(1, Math.max(0, newest - time) / YEAR) : 1
    const title = bigrams(doc.title)
    for (const text of chunk(doc.text)) {
      const tf = new Map<string, number>()
      // 제목 조각을 두 번 넣어 제목에서 맞으면 가중치가 2배가 되게 한다.
      for (const term of [...bigrams(text), ...title, ...title]) tf.set(term, (tf.get(term) ?? 0) + 1)
      for (const term of tf.keys()) df.set(term, (df.get(term) ?? 0) + 1)
      let length = 0
      for (const n of tf.values()) length += n
      entries.push({ doc, text, tf, length, fresh })
    }
  }
  const average = entries.reduce((sum, e) => sum + e.length, 0) / (entries.length || 1)
  return { entries, df, average }
}

// 조각마다 BM25 점수. 맞는 조각이 없으면 0이다.
function bm25(index: Index, query: string) {
  const terms = [...new Set(bigrams(query))]
  const total = index.entries.length
  return index.entries.map(entry => {
    let score = 0
    for (const term of terms) {
      const f = entry.tf.get(term)
      if (!f) continue
      const n = index.df.get(term) ?? 0
      const idf = Math.log(1 + (total - n + 0.5) / (n + 0.5))
      score += (idf * f * (K1 + 1)) / (f + K1 * (1 - B + (B * entry.length) / index.average))
    }
    return score
  })
}

export function search(index: Index, query: string, k = 3): Source[] {
  const scores = bm25(index, query).map((s, i) => s * index.entries[i].fresh)
  return top(index, order(scores).filter(i => scores[i] > 0), query, k)
}

// 벡터가 정규화돼 있어 내적이 곧 코사인 유사도다.
export function dot(a: Float32Array, b: Float32Array) {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i]
  return sum
}

// 하이브리드 검색. 글자 조각 순위와 의미 순위를 RRF(k=60)로 합치고, 의미 점수가 gate 미만인 조각은 버려 엉뚱한 자료를 숨긴다.
// gate 0.85: 실제 자료 묶음에서 학교와 무관한 질문 6개의 최고점이 0.845, 학교 질문 12개의 1등 최저점이 0.860이었다(2026-12-18).
// vectors[i]는 index.entries[i] 조각의 벡터다.
export function hybrid(index: Index, vectors: Float32Array[], query: string, q: Float32Array, k = 3, gate = 0.85): Source[] {
  const meaning = vectors.map(v => dot(v, q))
  const lexical = bm25(index, query)
  const rank = (scores: number[]) => {
    const r = new Array<number>(scores.length).fill(Infinity)
    order(scores).forEach((i, n) => { if (scores[i] > 0) r[i] = n })
    return r
  }
  const [rl, rm] = [rank(lexical), rank(meaning)]
  const fused = meaning.map((_, i) => (1 / (60 + rl[i]) + 1 / (60 + rm[i])) * index.entries[i].fresh)
  return top(index, order(fused).filter(i => meaning[i] >= gate), query, k)
}

const order = (scores: number[]) => scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a])

// 같은 문서의 조각은 한 번만 보여 준다. 같은 제목으로 다시 올린 공지도 한 번만 보여 준다.
function top(index: Index, ranked: number[], query: string, k: number): Source[] {
  const seen = new Set<string>()
  const out: Source[] = []
  for (const i of ranked) {
    const { doc, text } = index.entries[i]
    if (seen.has(doc.url) || seen.has(doc.title)) continue
    seen.add(doc.url).add(doc.title)
    out.push({ url: doc.url, title: doc.title, date: doc.date, board: doc.board, excerpt: excerpt(text, query), ask: isNotice(doc) ? askLines(doc.text) : [] })
    if (out.length === k) break
  }
  return out
}

// 공지 본문에서 고양 번호(031-8075, 031)8075 등)가 적힌 줄을 두 줄까지 그대로 뽑는다. 긴 줄은 번호 앞뒤만 남긴다.
// 안내 페이지는 연락처 표 전체가 들어 있어 첫 줄이 엉뚱한 부서일 수 있으므로 붙이지 않는다.
export function askLines(text: string): Ask[] {
  const out: Ask[] = []
  for (const line of text.split('\n')) {
    const m = line.match(/031[)\-.\s]{0,2}8075-(\d{4})/)
    if (!m) continue
    const start = line.length > 80 ? Math.max(0, m.index! - 40) : 0
    const ask = { text: (start ? '…' : '') + line.slice(start, start + 80), dial: `031-8075-${m[1]}` }
    if (!out.some(a => a.text === ask.text)) out.push(ask)
    if (out.length === 2) break
  }
  return out
}

function excerpt(text: string, query: string) {
  const at = query.split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2)
    .map(w => text.indexOf(w.slice(0, 2))).filter(i => i >= 0).sort((a, b) => a - b)[0] ?? 0
  const start = Math.max(0, at - 40)
  return (start ? '…' : '') + text.slice(start, start + 140).replace(/\s+/g, ' ').trim()
}
