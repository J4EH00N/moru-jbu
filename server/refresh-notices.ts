import { renameSync, writeFileSync } from 'node:fs'
import { BOARDS, get, parseList, parseView, SITE, skipTitle } from '../scripts/crawl-school.ts'
import type { Corpus } from '../src/chat/types.ts'
import { todayKst } from '../src/chat/account/alerts.ts'
import { chunk } from '../src/chat/search/rank.ts'
import { embed } from './embed.ts'

function save(file: string, data: unknown) {
  const temp = file + '.' + process.pid + '.tmp'
  writeFileSync(temp, JSON.stringify(data))
  renameSync(temp, file)
}

// 수집기와 같은 게시판과 요청 간격을 사용한다. 사용자 입력을 URL로 요청하지 않는다.
export async function refreshNotices(file: string, read: () => Corpus, tracked: Set<string>, load = get, deadline = Infinity) {
  const initial = read()
  const docs = new Map(initial.docs.map(doc => [doc.url, doc]))
  const vectors = initial.docs.some(d => d.vectors?.length)
  const today = todayKst()
  let updated = 0, boards = 0, failures = 0, checked = 0
  const available = () => Date.now() + 22000 < deadline
  const labels = new Map<string,string>()
  const targets = new Map<string,string>()
  const recheck = new Map<string,string>()
  // Rotate through unchanged titles to catch edits to the body without a full crawl.
  const slot = Math.floor(Date.now()/1800000)
  for (const board of BOARDS) {
    const prefix = `/board.es?mid=${board.mid}&bid=${board.bid}`
    const path = SITE + prefix + '&act=view&list_no='
    for (const url of tracked) {
      if (url.startsWith(path) && /^\d+$/.test(url.slice(path.length))) targets.set(url,board.name)
    }
    if (!available()) break
    const known:string[] = []
    try {
      for (let n = 1; n <= 3; n++) {
        if (!available()) { failures++; break }
        const rows = parseList(await load(prefix + '&nPage=' + n))
        if (n === 1) {
          if (!rows.length) throw Error('Empty board')
          boards++
        }
        let reachedKnown = false
        for (const row of rows) {
          const url = path + row.listNo
          if (skipTitle(row.title) || labels.has(url)) continue
          labels.set(url,row.title)
          const doc = docs.get(url)
          const title = doc?.title
          if (doc?.listTitle === row.title || title === row.title ||
              (row.title.endsWith('..') && title?.startsWith(row.title.slice(0,-2)))) {
            if (!row.pinned) reachedKnown = true
            if (!tracked.has(url)) known.push(url)
          } else targets.set(url,board.name)
        }
        if (!rows.length || reachedKnown) break
      }
      if (known.length && Number.isFinite(deadline)) recheck.set(known[slot % known.length],board.name)
    } catch { failures++; console.warn(board.name, '새 글 수집 실패') }
  }
  // 목록을 모두 확인한 뒤 구독 글과 새 글의 본문을 읽는다.
  for (const [url,board] of [...targets,...recheck]) {
    if (!available()) { failures++; break }
    try {
      const view = parseView(await load(url.slice(SITE.length)))
      if (!view.date || !view.title || (!view.text && !view.poster)) throw Error('Invalid notice')
      checked++
      if (skipTitle(view.title)) continue
      const before = docs.get(url)
      const label = labels.get(url)
      const listTitle = label && label !== view.title ? label : undefined
      if (view.title === before?.title && view.text === before.text && view.poster === before.poster &&
          listTitle === before.listTitle && view.date === before.date) continue
      const next = { url, ...view, listTitle, board, fetchedAt: today }
      if (vectors) {
        const items = await embed(chunk(view.text).map(t => view.title + '\n' + t), 'passage')
        docs.set(url, { ...next, vectors: items.map(v => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64')) })
      } else docs.set(url, next)
      updated++
    } catch { failures++; console.warn(board, '공지 갱신 실패') }
  }
  if (initial !== read()) failures++
  else if (updated) save(file, { builtAt: today, docs: [...docs.values()] })
  return {boards, checked, updated, failures, total: read().docs.length, complete: boards === BOARDS.length && failures === 0}
}
