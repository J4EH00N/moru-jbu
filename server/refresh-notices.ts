import { renameSync, writeFileSync } from 'node:fs'
import { BOARDS, get, parseList, parseView, SITE, skipTitle } from '../scripts/crawl-school.ts'
import type { Corpus } from '../src/chat/types.ts'
import { todayKst } from '../src/chat/alerts.ts'
import { chunk } from '../src/chat/search.ts'
import { embed } from './embed.ts'

// 수집기와 같은 게시판과 요청 간격을 사용한다. 사용자 입력을 URL로 요청하지 않는다.
export async function refreshNotices(file: string, read: () => Corpus, tracked: Set<string>, load = get) {
  const initial = read()
  const docs = new Map(initial.docs.map(doc => [doc.url, doc]))
  const vectors = initial.docs.some(d => d.vectors?.length)
  const today = todayKst()
  let updated = false
  for (const board of BOARDS) {
    const prefix = `/board.es?mid=${board.mid}&bid=${board.bid}`
    const path = prefix + '&act=view&list_no='
    const targets = new Set([...tracked].filter(s => s.startsWith(SITE + path) && /^\d+$/.test(s.slice((SITE + path).length))))
    try {
      for (let n = 1; n <= 3; n++) {
        const rows = parseList(await load(prefix + '&nPage=' + n))
        let fresh = 0
        for (const row of rows) {
          const url = SITE + path + row.listNo
          if (skipTitle(row.title)) continue
          if (!docs.has(url) || docs.get(url)?.title !== row.title) {
            if (!targets.has(url)) fresh++
            targets.add(url)
          }
        }
        if (!fresh) break
      }
    } catch { console.warn(board.name, '새 글 수집 실패') }
    for (const url of targets) {
      try {
        const view = parseView(await load(url.slice(SITE.length)))
        const before = docs.get(url)
        if (!view.text || !view.date || !view.title || skipTitle(view.title) ||
          (view.title === before?.title && view.text === before.text)) continue
        const next = { url, ...view, board: board.name, fetchedAt: today }
        if (vectors) {
          const items = await embed(chunk(view.text).map(t => view.title + '\n' + t), 'passage')
          docs.set(url, { ...next, vectors: items.map(v => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64')) })
        } else docs.set(url, next)
        updated = true
      } catch { console.warn(board.name, '공지 갱신 실패') }
    }
  }
  if (updated && initial === read()) {
    const temp = file + '.' + process.pid + '.tmp'
    writeFileSync(temp, JSON.stringify({ builtAt: today, docs: [...docs.values()] }))
    renameSync(temp, file)
  }
}
