export const policyVersion = '2026-12-20'
export const groups = ['재학생', '복학생', '편입생', '신입생', '휴학생', '졸업예정자'] as const
export type Group = typeof groups[number] | ''
// 날짜가 없을 때 null은 학교가 추후 공지를 예고한 경우, 빈 문자열은 날짜를 특정할 수 없는 경우다.
export type NoticeDates = Partial<Record<Group, string | null>>
export function dateFor(dates: NoticeDates | undefined, group: Group) {
  return dates && group in dates ? dates[group] : dates?.['']
}
export function questionGroup(text: string): Group {
  return groups.find(group => text.includes(group)) ?? ''
}

export const lastCohort = new Date(Date.now() + 9 * 3600000).getUTCFullYear() + 1
export function isCohort(year: unknown): year is number {
  return typeof year === 'number' && Number.isInteger(year) && year >= 2000 && year <= lastCohort
}
export const campuses = ['고양창의캠퍼스', '충청국제캠퍼스'] as const
export type Campus = typeof campuses[number] | ''
export function campusOf(text: string): Campus {
  // 지역 행사(고양시, 충청남도 등)는 캠퍼스 전용 공지로 제한하지 않는다.
  const goyang = /(?:^|[^가-힣])고양(?=창의|캠퍼스|생활관|기숙사|[\s)\],·]|$)/.test(text)
  const chung = /(?:^|[^가-힣])충청(?=국제|캠퍼스|생활관|기숙사|[\s)\],·]|$)/.test(text)
  return goyang === chung ? '' : goyang ? campuses[0] : campuses[1]
}
export const grades = ['1', '2', '3', '4']
export const interests = ['장학금', '기숙사', '수강신청', '취업', '비교과', '졸업'] as const
export type Interest = typeof interests[number]
export type Profile = {
  major: string; grade: string; group: Group; cohort: number | null
  campus: Campus; interests: Interest[]; historyEnabled: boolean
}
export const emptyProfile: Profile = {
  major:'', grade:'', group:'', cohort:null, campus:'', interests:[], historyEnabled:false,
}
export type Recommendation = { url: string; title: string; date: string; reasons: string[] }
export type HistoryItem = { id: number; question: string; answer: string; created: number }
export type Subscription = {
  id: number; url: string; title: string; groupName: Group; watching: boolean
  deadline: string; pending?: boolean; dates?: NoticeDates; latestUrl: string
}
export type Alert = {
  id: number; title: string; url: string; summary: string; created: number; seen: boolean
}
export type Dashboard = {
  operator?: boolean
  refreshWarning?: boolean
  user?: Profile & { name: string; configured: boolean }
  recommendations: Recommendation[]
  subscriptions: Subscription[]
  alerts: Alert[]
}
export const todayKst = (now = Date.now()) => new Date(now + 9 * 3600000).toISOString().slice(0, 10)
export const daysLeft = (day: string, now = Date.now()) => (Date.parse(day) - Date.parse(todayKst(now))) / 86400000
