// 학교 자료 묶음 검색. 형태소 분석기 없이 글자 두 개씩 끊은 조각(바이그램)으로 BM25 점수를 내고, 벡터가 있으면 의미 순위와 합친다.
import { campusOf, campuses, type Campus } from '../account/alerts.ts'
import type { Ask, Doc, Source } from '../types.ts'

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
  // 이미지 공지도 제목으로 검색할 수 있게 빈 본문 한 조각을 남긴다.
  if (rest || !parts.length) parts.push(rest)
  return parts
}

// fresh: 관련도에 곱하는 날짜 가중. 공지는 자료 묶음의 가장 최근 공지보다 1년 오래되면 0.8배까지 낮추고 안내 페이지는 1배다.
type Entry = { doc: Doc; text: string; tf: Map<string, number>; length: number; fresh: number }
export type Index = { campus?: Campus; entries: Entry[]; df: Map<string, number>; average: number }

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

// 제목에 맞는 자료만 고르고, 공지를 안내 페이지보다 먼저 보여 준다.
export function titleSearch(index: Index, query: string, accepts: (title: string, doc: Doc) => boolean) {
  const matches = index.entries.flatMap(({ doc }, i) => {
    if (i && index.entries[i - 1].doc === doc) return []
    return accepts(doc.title.replace(/\s/g, ''), doc) ? [i] : []
  })
  matches.sort((a, b) => {
    const left = index.entries[a].doc, right = index.entries[b].doc
    return Number(isNotice(right)) - Number(isNotice(left)) || right.date.localeCompare(left.date)
  })
  return top(index, matches, query, 3)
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
    const campus = campusOf(doc.title)
    if (index.campus && campus && campus !== index.campus) continue
    if (seen.has(doc.url) || seen.has(doc.title)) continue
    seen.add(doc.url).add(doc.title)
    out.push({ url: doc.url, title: cleanLine(doc.title) || doc.title, date: doc.date, board: doc.board, excerpt: doc.poster ? '이미지 공지 · 원문 보기' : excerpt(text, query), ask: isNotice(doc) ? askLines(doc.text, campus || index.campus) : [] })
    if (out.length === k) break
  }
  return out
}

// 검색용 원문과 임베딩 조각은 그대로 두고 표시할 때만 장식과 다운로드 통계를 걷어낸다.
export function cleanLine(line: string) {
  return line.trim()
    .replace(/^(?:<\s*(?:공\s*[고지]|필독사항|안\s*내)\s*>|[*=\-─\s]*아\s*래[*=\-─\s]*$)/, '')
    .replace(/^(?:첨부파일|다운로드|미리보기|\(.*다운로드\s*:\s*\d+회.*\))$/, '')
    .replace(/^[\s※●○□■◆◇★☆▣📌\uE000-\uF8FF☞▶▷▪◎☎·•*-]+/u, '')
    .replace(/\*{2,}|[★☆]+$/g, '').replace(/\s+/g, ' ').trim()
}

const phone = /(031[)\-.\s]{0,3}8075|041[)\-.\s]{0,3}750)[-.\s](\d{4})(?!\d)(?:\s*[~～]\s*\d{1,4})?/g
const fax = /(?:f\s*a\s*x|팩\s*스|팩시밀리|모사전송)/i

export function askLines(text: string, campus: Campus = ''): Ask[] {
  const numbers = new Map<string, Ask>()
  const excluded = new Set<string>()
  let previous = ''
  for (const raw of text.split('\n')) {
    const line = cleanLine(raw)
    if (!line) continue
    let start = 0
    for (const match of line.matchAll(phone)) {
      const chung = match[1].startsWith('041')
      // 금산군청도 041-750을 사용한다. 학교 교내 번호 대역만 연결한다.
      if (chung && !match[2].startsWith('6')) continue
      const dial = (chung ? '041-750-' : '031-8075-') + match[2]
      const prefix = line.slice(start, match.index).trim()
      start = match.index + match[0].length
      if (campus && chung !== (campus === campuses[1])) continue
      const next = line.slice(start)
      const context = prefix || previous
      if ((fax.test(context) && !/(?:전화|문의|tel)[^:]*[:：]?\s*$/i.test(context.split(fax).at(-1)!)) ||
          /^\s*[(（]\s*(?:팩스|fax)\s*[)）]/i.test(next)) {
        excluded.add(dial)
        continue
      }
      const label = prefix.replace(/^(?:\d+|[가나다라마바사아자차카타파하])[.)]\s*/, '').replace(/^문의(?:사항|처)?\s*[:：]\s*/, '')
        .replace(/☎|(?:fax|팩스).*(?=전화)/gi, '').replace(/^[,;/\s]+|[,;/\s]+$/g, '')
      const name = label.length > 48 ? '…' + label.slice(-47) : label
      const wrapped = name.endsWith('(') && next.startsWith(')')
      const display = wrapped ? name + dial + ')' : [name, dial].filter(Boolean).join(' ')
      if (!numbers.has(dial)) numbers.set(dial, { text: display, dial })
    }
    previous = line
  }
  return [...numbers.values()].filter(a => !excluded.has(a.dial)).slice(0, 2)
}

function excerpt(text: string, query: string) {
  const lines = text.split('\n').map(cleanLine).filter(s => s.length >= 4 && !/(?:8075|750)[-. ]\d{4}|^https?:|^<.*>$/.test(s))
  const words = query.split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2)
  const relevant = lines.find(l => words.some(w => l.includes(w)))
  const first = relevant ?? lines[0] ?? ''
  const next = lines[lines.indexOf(first) + 1]
  const line = next && /[을를과와며,]$/.test(first) && first.length + next.length < 130 ? first + ' ' + next : first
  const hit = words.map(w => line.indexOf(w)).filter(i => i >= 0).sort((a, b) => a - b)[0] ?? 0
  const start = Math.max(0, hit - 42)
  return (start ? '…' : '') + line.slice(start, start + 135).trim() + (line.length > start + 135 ? '…' : '')
}
