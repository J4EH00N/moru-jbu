// 학교 홈페이지 공지와 안내 페이지를 모아 server/chat/corpus.json을 새로 만든다. 실행: npm run crawl
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import type { Corpus, Doc } from '../src/chat/types.ts'

export const SITE = 'https://www.joongbu.ac.kr'
const UA = 'Mozilla/5.0 (compatible; campus-contact-bot/0.1)'
export const BOARDS = [
  { name: '학사공지', mid: 'a10301000000', bid: '0007' },
  { name: '장학공지', mid: 'a10302000000', bid: '0008' },
  { name: '비교과공지', mid: 'a10303000000', bid: '0009' },
  { name: '일반공지', mid: 'a10504010000', bid: '0023' },
]
// 고양 연락처, 등록, 수강신청, 시험/성적, 학적변동, 복수전공/전과, 졸업, 장학제도, 인터넷학자금대출, 학생증, 증명서, 고양 생활관, 고양 스쿨버스
const MENUS = ['a10108020100', 'a10305020000', 'a10305030100', 'a10305040100', 'a10305050000', 'a10305060100', 'a10305080100',
  'a10305110100', 'a10305120000', 'a10305150100', 'a10307010000', 'a10404010000', 'a10107020000']

// 학교 공지 본문에 실제로 나온 엔티티들. sim은 번호 범위(1273~4)에 쓰여 ~로 바꾼다.
const NAMED: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", middot: '·', bull: '•', rarr: '→', harr: '↔',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', ndash: '–', sim: '~', times: '×', divide: '÷', prime: '′', sdot: '·', clubs: '♣', zwj: '',
}

export function decode(text: string) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, name: string) =>
    name[0] !== '#' ? NAMED[name.toLowerCase()] ?? whole
      : String.fromCodePoint(name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))))
}

export function htmlToText(html: string) {
  return decode(html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d|caption|dt|dd)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]+>/g, ''))
    .split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
}

const ymd = (m: RegExpMatchArray | null) => (m ? `${m[1]}-${m[2]}-${m[3]}` : '')

// 학생 이름이 실릴 수 있는 글과 충청 캠퍼스만의 글은 모으지 않는다.
export function skipTitle(title: string) {
  return /명단|합격자|수상|시상|선발\s*결과/.test(title) || (/충청/.test(title) && !/고양/.test(title))
}

export function parseList(html: string) {
  const body = html.slice(Math.max(0, html.indexOf('id="listView"')))
  // 맨 위 고정 공지는 <ul class="notice">라서 속성이 있는 ul도 읽는다.
  return [...body.matchAll(/<ul\b[^>]*>([\s\S]*?)<\/ul>/g)].flatMap(([htmlRow, row]) => {
    const link = row.match(/list_no=(\d+)[^"]*"[^>]*title="([^"]*)"/)
    const date = row.match(/>\s*(\d{4})\/(\d{2})\/(\d{2})\s*</)
    if (!link || !date) return []
    const dept = row.match(/aria-title="작성부서">([^<]*)</)?.[1] ?? ''
    const pinned = /^<ul\b[^>]*class="notice"/.test(htmlRow)
    return [{ pinned, listNo: link[1], title: decode(link[2]).trim(), dept: dept.trim(), date: ymd(date) }]
  })
}

export function parseView(html: string) {
  const view = html.slice(Math.max(0, html.indexOf('class="tstyle_view"')))
  const marker = view.indexOf('class="tb_contents"')
  if (marker < 0) throw Error('Missing notice body')
  const start = view.indexOf('>', marker) + 1
  const button = view.indexOf('class="BtnArea"', start)
  const body = view.slice(start, button > 0 ? view.lastIndexOf('<', button) : undefined)
  const text = htmlToText(body)
  const images = text ? [] : [...body.matchAll(/<img\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/gi)].map(m => m[1])
  return {
    title: htmlToText(view.match(/class="title">([\s\S]*?)<\/div>/)?.[1] ?? ''),
    dept: view.match(/class="write"><strong>[^<]*<\/strong><span>([^<]*)</)?.[1].trim() ?? '',
    date: ymd(view.match(/class="date"><strong>[^<]*<\/strong><span>(\d{4})\/(\d{2})\/(\d{2})/)),
    text,
    poster: images.length ? createHash('sha256').update(images.join('\n')).digest('hex') : undefined,
  }
}

export function parseMenu(html: string) {
  const start = html.indexOf('>', html.indexOf('class="content_body"')) + 1
  const info = html.indexOf('class="contentInfo"', start)
  const title = (html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '').replace(/\s*:\s*중부대학교\s*$/, '')
    .split('|').map(s => s.trim()).filter(Boolean).join(' · ')
  const dept = html.match(/class="department">([^<]*)</)?.[1].trim() ?? ''
  const tel = html.match(/class="tel">([^<]*)</)?.[1].trim() ?? ''
  const body = htmlToText(html.slice(start, info > 0 ? html.lastIndexOf('<', info) : undefined))
  return {
    title, dept,
    date: ymd(html.match(/class="duty_date">[\s\S]*?(\d{4})\/(\d{2})\/(\d{2})/)),
    text: dept ? `${body}\n담당부서 ${dept} ${tel}`.trim() : body,
  }
}

export async function get(path: string) {
  await new Promise(resolve => setTimeout(resolve, 1000))
  const res = await fetch(SITE + path, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw Error(`${res.status} ${path}`)
  return res.text()
}

async function crawl() {
  const today = new Date().toISOString().slice(0, 10)
  const since = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10)
  const docs: Doc[] = []
  for (const mid of MENUS) {
    const page = parseMenu(await get(`/menu.es?mid=${mid}`))
    docs.push({ url: `${SITE}/menu.es?mid=${mid}`, title: page.title, date: page.date, dept: page.dept, board: '학교 안내', fetchedAt: today, text: page.text })
  }
  for (const board of BOARDS) {
    const seen = new Set<string>()
    for (let n = 1; n <= 60; n++) {
      const fresh = parseList(await get(`/board.es?mid=${board.mid}&bid=${board.bid}&nPage=${n}`))
        .filter(row => row.date >= since && !seen.has(row.listNo))
      // 고정 공지는 쪽마다 다시 나오므로 새 글이 없는 쪽에서 멈춘다.
      if (!fresh.length) break
      for (const row of fresh) {
        seen.add(row.listNo)
        if (skipTitle(row.title)) continue
        const path = `/board.es?mid=${board.mid}&bid=${board.bid}&act=view&list_no=${row.listNo}`
        const view = parseView(await get(path))
        if ((view.text || view.poster) && !skipTitle(view.title)) docs.push({ url: SITE + path, poster: view.poster, title: view.title || row.title, date: view.date || row.date, dept: view.dept || row.dept, board: board.name, fetchedAt: today, text: view.text })
      }
      console.log(`${board.name} ${n}쪽, 누적 ${docs.length}건`)
    }
  }
  const corpus: Corpus = { builtAt: today, docs }
  mkdirSync('server/chat', { recursive: true })
  writeFileSync('server/chat/corpus.json', JSON.stringify(corpus))
  console.log(`문서 ${docs.length}건 저장: server/chat/corpus.json`)
}

if (process.argv[1] === import.meta.filename) await crawl()
