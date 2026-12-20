import type { Doc } from '../src/chat/types.ts'
import { campusOf, groups, type Group } from '../src/chat/account/alerts.ts'
import { dormSchedule } from './notice-answer.ts'
import { cleanLine } from '../src/chat/search/rank.ts'

const compact = (s: string) => s.replace(/\s+/g, '')
const date = /(20\d\d)[./-]\s*(\d{1,2})[./-]\s*(\d{1,2})(?!\d)/
function iso(value: string) {
  const match = value.match(date)
  if (!match) return ''
  const day = [match[1], match[2].padStart(2, '0'), match[3].padStart(2, '0')].join('-')
  return Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day) ? day : ''
}

// 마감으로 명시된 날짜나 신청 기간의 끝만 쓴다. 발표일, 입금일, 학생별로 다른 날짜는 추측하지 않는다.
export function deadlineOf(doc: Doc, group: Group) {
  const lines = doc.text.split('\n').map(cleanLine).filter(Boolean)
    .map(line => line.replace(/[’'‘](\d{2})(?=\.\s*\d{1,2}\.)/g, '20$1'))
  const schedule = dormSchedule(lines, group)
  if (schedule) {
    if (schedule.includes('추후')) return ''
    const dates = new Set(schedule.split('\n').map(s => iso(s.split('~')[1] ?? '')))
    return dates.size === 1 ? [...dates][0] : ''
  }
  if (lines.some(line => compact(line) === '합격자발표')) return ''
  const dates = new Set<string>()
  for (const [i, line] of lines.entries()) {
    if (line === '신청/제출' && /전과/.test(doc.title)) {
      if (!group || lines[i - 1]?.includes(group)) dates.add(iso(lines[i + 1]?.split('~')[1] ?? ''))
      continue
    }
    if (group && groups.some(g => line.includes(g)) && !line.includes(group)) continue
    if (!/(신청|접수)\s*(기간|기한|마감)|마감일|장학금\s*신청\)/.test(line) || /기존|변경 전/.test(line)) continue
    const parts = line.split(/[~∼～]/)
    if (parts.length === 1 && !/마감|기한|까지/.test(line)) continue
    const end = parts.at(-1)!
    if (end.match(new RegExp(date, 'g'))?.length === 1) dates.add(iso(end))
    else if (parts.length === 2 && parts[0].match(new RegExp(date,'g'))?.length === 1) {
      // 2026.12.1(화) 09:00~12.4(금) 18:00. Never guess a year across New Year.
      const start = iso(parts[0])
      const short = end.match(/^\s*(\d{1,2})[./-]\s*(\d{1,2})(?!\d)/)
      if (start && short) {
        const finish = iso(`${start.slice(0,4)}.${short[1]}.${short[2]}`)
        dates.add(finish >= start ? finish : '')
      }
    }
  }
  return dates.size === 1 ? [...dates][0] : ''
}

const term = (s: string) => compact(s).match(/(20\d\d)(?:학?년도?|[-.])([12])학기/)
const housing = /생활관|기숙사|수경재/
const housingEvent = /관생모집|입사신청|입사모집|신청기간|신청일정|모집일정|신청안내/
const words = (s: string) => s.split(/[^가-힣a-zA-Z0-9]+/).filter(w =>
  w.length > 1 && !/^(?:20\d\d|[12]학기|안내|신청|모집|일정|변경|접수|기간|추가|연장|공지|공고|대상|고양창의캠퍼스|충청국제캠퍼스)$/.test(w))

// URL이 다른 후속 글은 학기, 학생 구분, 주제가 모두 맞을 때만 연결한다.
export function follows(base: Doc, next: Doc, group: Group) {
  if (base.url === next.url || next.date < base.date || base.board !== next.board) return false
  const a = compact(base.title), b = compact(next.title)
  const campus = campusOf(next.title)
  if (campus && campus !== campusOf(base.title)) return false
  const from = term(a), to = term(b)
  if (from && (!to || from[1] !== to[1] || from[2] !== to[2])) return false
  if (group && !b.includes(group)) {
    if (groups.some(g => b.includes(g))) return false
    if (!next.text.includes(group)) {
      // 전과 승인 변경 공지에는 학생 구분 대신 기존 발표 시각만 적힌 경우가 있다.
      const before = next.text.match(/\[기존\]\s*(20\d\d\.\d+\.\d+)/)?.[1]
      if (!before || !a.includes('전과') || !b.includes('전과')) return false
      const block = base.text.split(/[￭■]/).find(part => part.trimStart().startsWith(group))
      if (!block?.includes(before)) return false
    }
  }
  if (housing.test(a) && housingEvent.test(a)) {
    return housing.test(b) && housingEvent.test(b) && !/방학|잔류|환불/.test(b + a)
  }
  if (/전과/.test(a) && /전과/.test(b)) return /승인|변경|연장|정정/.test(b)
  if (!/변경|연장|정정|수정|추가모집/.test(b)) return false
  const keywords = [...new Set(words(base.title))].filter(word => !/^\d+(년|차|학년도)$/.test(word))
  return keywords.length > 0 && keywords.filter(w => b.includes(w)).length >= Math.min(keywords.length, 2)
}

export function changeSummary(doc: Doc, oldDeadline: string, deadline: string) {
  if (deadline && deadline !== oldDeadline) return oldDeadline
    ? `신청 마감일이 ${oldDeadline}에서 ${deadline}로 바뀌었어요.` : `신청 마감일은 ${deadline}이에요.`
  const revised = doc.text.split('\n').find(line => /^\s*\[변경\]/.test(line) && date.test(line))
  return revised ? revised.trim().slice(0, 110) : ''
}
