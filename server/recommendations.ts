import { groups, todayKst, type Interest, type Profile, type Recommendation } from '../src/chat/account/alerts.ts'
import type { Doc } from '../src/chat/types.ts'
import { deadlineOf } from './notice-tracking.ts'

const topics: Record<Interest, RegExp> = {
  장학금: /장학|국가근로|학자금/,
  기숙사: /기숙사|생활관|수경재|관생모집/,
  수강신청: /수강|계절학기|학점인정/,
  취업: /취업|채용|인턴|일자리|현장실습|진로/,
  비교과: /비교과|공모전|서포터즈|대외활동|동아리/,
  졸업: /졸업|학위수여|학위증/,
}
const compact = (value: string) => value.replace(/\s+/g, '')

// A school year such as "2026학년도" is neither sixth grade nor a cohort.
function targetMatches(title: string, value: number, kind: '학년' | '학번') {
  const pattern = kind === '학년'
    ? /(?<!\d)([1-6](?:(?:학년)?[·,/~-][1-6])*)학년(?!도)(이상|이하|부터)?/g
    : /(?<!\d)((?:20)?\d\d(?:(?:학번)?[·,/~-](?:20)?\d\d)*)학번(이전|이후|부터)?/g
  const targets = [...title.replace(/[∼～]/g,'~').matchAll(pattern)]
  if (!targets.length) return undefined
  return targets.some(([,list,qualifier])=>{
    const numbers = list.split(/[·,/~-]/).map(item=>Number(item.replace(kind,'').slice(-2)))
    if (qualifier==='이하' || qualifier==='이전') return value <= numbers[0]
    if (qualifier) return value >= numbers[0]
    if (/[~-]/.test(list)) return value >= numbers[0] && value <= numbers.at(-1)!
    return numbers.includes(value)
  })
}

// Only explicit targeting in a title can rule out a student. Body text can
// mention several audiences, so it supplies positive matches only.
export function recommend(docs: Iterable<Doc>, p: Profile, saved: Set<string>, now = Date.now()): Recommendation[] {
  const ranked = []
  const today = todayKst(now)
  const major = compact(p.major).replace(/(?:학과|전공)$/, '')
  for (const doc of docs) {
    if (saved.has(doc.url) || !doc.date || doc.date > today) continue
    const age = (Date.parse(today) - Date.parse(doc.date)) / 86400000
    if (!Number.isFinite(age) || age > 90) continue
    const title = compact(doc.title)
    const goyang = /고양/.test(title)
    const chung = /충청/.test(title)
    if (p.campus && goyang !== chung && p.campus.startsWith('고양') !== goyang) continue
    const audiences = groups.filter(g => title.includes(g))
    if (p.group && audiences.length && !audiences.includes(p.group)) continue
    const grade = p.grade ? targetMatches(title, Number(p.grade), '학년') : undefined
    const year = p.cohort ? targetMatches(title, p.cohort % 100, '학번') : undefined
    if (grade === false || year === false) continue

    const text = title + ' ' + compact(doc.text.slice(0, 1500))
    const reasons: string[] = []
    let score = 0
    if (major.length >= 2 && text.includes(major)) { reasons.push(p.major); score += 8 }
    for (const interest of p.interests) {
      if (topics[interest].test(title + doc.board)) { reasons.push(interest); score += 5 }
    }
    if (p.grade && (grade || targetMatches(text, Number(p.grade), '학년'))) { reasons.push(p.grade+'학년'); score += 2 }
    if (p.group && text.includes(p.group)) { reasons.push(p.group); score += 2 }
    if (p.cohort && (year || targetMatches(text, p.cohort % 100, '학번'))) {
      reasons.push(String(p.cohort).slice(-2)+'학번'); score += 3
    }
    if (p.campus && goyang !== chung) { reasons.push(p.campus); score++ }
    if (!score) continue
    const deadline = deadlineOf(doc, p.group)
    if (deadline && deadline < today) continue
    ranked.push({score: score - age / 15, item: {url:doc.url, title:doc.title, date:doc.date, reasons}})
  }
  return ranked.sort((a,b) => b.score - a.score || b.item.date.localeCompare(a.item.date)).slice(0,5).map(r=>r.item)
}
