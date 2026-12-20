import { cleanLine } from '../src/chat/search/rank.ts'
import type { Doc, Source } from '../src/chat/types.ts'

// Read both sides of the academic-year cutoff from the same school table.
export function creditAnswer(question: string, doc: Doc, cohort: number | null) {
  const table = doc.text.replace(/\s/g, '').split('수강신청가능학점').at(-1) ?? ''
  const eighth = /(?:^|[^\d])8\s*학기/.test(question)
  const section = table.split(eighth ? '8학기수강신청자일반학과' : '1~7학기수강신청자일반학과')[1]?.split('간호학과')[0]
  const rows = [...(section?.matchAll(/(20\d{2})학번(이전|부터)(\d+~\d+학점)/g) ?? [])]
  if (rows.length !== 2 || rows[0][2] !== '이전' || rows[1][2] !== '부터' ||
      Number(rows[0][1]) + 1 !== Number(rows[1][1])) return
  const years = [...question.matchAll(/(?<!\d)(?:20)?(\d{2})\s*학번/g)]
  const year = years.length > 1 || /비교|학번별|전체/.test(question) ? null
    : years.length === 1 ? 2000 + Number(years[0][1]) : cohort
  const label = '일반학과 ' + (eighth ? '8학기' : '1~7학기') + ' 기준'
  const ranges = year ? year + '학번은 ' + rows[Number(year >= Number(rows[1][1]))][3] + '을 신청할 수 있어요.'
    : rows[0][1] + '학번까지는 ' + rows[0][3] + ', ' + rows[1][1] + '학번부터는 ' + rows[1][3] + '이에요.'
  return label + '으로 ' + ranges + '\n이월학점은 제외한 범위예요. 간호학과와 성적우수자·성적경고자 등은 원문의 별도 기준을 확인하세요.'
}

const section = /^(?:\d{1,2}|[가나다라마바사아자차카타파하])[.)]\s*/
const fields = [
  { want: /언제|기간|마감|일정|날짜|시간/, label: /신청|접수|기간|일정|일시|마감|입사일|발표|기한|시간|일자/, date: true },
  { want: /대상|자격|누가|조건/, label: /대상|자격|요건/ },
  { want: /방법|어떻게|절차|어디서/, label: /방법|절차|신청경로/ },
  { want: /장소|위치|어디로/, label: /장소|위치|제출처|접수처/ },
  { want: /비용|얼마|요금|입사비|생활관비/, label: /입사비|생활관비|비용|요금|참가비|수강료/ },
  { want: /서류|준비물/, label: /서류|준비물/ },
]

// 표에서 열 이름과 행 구조가 모두 확인될 때만 학생 구분별 날짜를 읽는다.
export function dormSchedule(lines: string[], question: string) {
  const header = lines.findIndex((l, i) => l.replace(/\s/g, '') === '신청기간' && lines[i + 1]?.replace(/\s/g, '') === '합격자발표')
  if (header < 0) return
  const groups = new Map<string, string[]>()
  for (let i = header + 2; i < lines.length && !section.test(lines[i]); i++) {
    const who = lines[i]
    if (!/^(신입생\((수시|정시)\)|재학생|복학생|편입생)$/.test(who)) continue
    const group = question.match(/수시|정시/) ?? question.match(/신입생|재학생|복학생|편입생/)
    if (group && !who.includes(group[0])) continue
    const row = lines.slice(i + 1, i + 5).join(' ').replace(/\.\([월화수목금토일]\)/g, '')
    const period = row.match(/^(\d{4}\.\d{1,2}\.\d{1,2}) ~ (\d{4}\.\d{1,2}\.\d{1,2})( \d+시 (?:이전|까지))?/)?.[0]
    const value = period ?? (lines[i + 1] === '추후 일정 공지' ? '추후 공지' : '')
    if (value) groups.set(value, [...(groups.get(value) ?? []), who])
  }
  return [...groups].map(([period, who]) => who.join('·') + '  ' + period).join('\n')
}

// 한 공지에 여러 일정이 있으면 대상별 행을 먼저 읽는다. 다른 행의 날짜로 보완하지 않는다.
export function scheduleAnswer(question: string, doc: Doc) {
  const q = question.replace(/\s/g, '')
  if (/전화|연락처|문의처|제출서류|준비물/.test(q)) return
  if (/변경/.test(doc.title) && /일정|기간|발표|언제|변경|바뀌|바뀐/.test(q)) {
    const dates = new Map<string, string[]>()
    for (const raw of doc.text.split('\n')) {
      const row = cleanLine(raw).match(/^\[?(기존|변경\s*전|변경\s*후|변경)\]?\s*[:：]?\s*(\d{4}[.년/-]\s*\d{1,2}[.월/-]\s*\d{1,2}.*)$/)
      if (!row) continue
      const label = /기존|전/.test(row[1]) ? '기존' : '변경'
      dates.set(label, [...(dates.get(label) ?? []), row[2]])
    }
    const before = dates.get('기존'), after = dates.get('변경')
    if (after?.length === 1 && (!before || before.length === 1)) {
      return '「' + doc.title + '」의 변경된 일정이에요.\n변경 후  ' + after[0] + (before ? '\n변경 전  ' + before[0] : '')
    }
    if (dates.size || /일정\s*변경/.test(doc.title)) {
      return '「' + doc.title + '」에서 변경된 일시를 특정하기 어려워요. 아래 원문을 확인해 주세요.'
    }
  }
  if (!/휴학/.test(doc.title) || !/휴학/.test(q)) return
  if (/방법|어떻게|절차|서류|어디/.test(q) && !fields[0].want.test(q)) return
  const military = /(?:입대|군입대|군)휴학/.test(q)
  const general = /일반휴학/.test(q)
  const rows: string[] = []
  for (const raw of doc.text.split('\n')) {
    const line = cleanLine(raw).replace(section, '')
    const match = line.match(/^(일반|입대|군입대|군)\s*휴학\s*(?:\([^)]*\))?\s*[:：]\s*(.+)$/)
    if (!match || !/상시|\d{1,4}\s*[.월/-]\s*\d/.test(match[2])) continue
    if (military && !general && match[1] === '일반') continue
    if (general && !military && match[1] !== '일반') continue
    rows.push(line)
  }
  if (rows.length) return '「' + doc.title + '」의 신청 기간이에요.\n' + rows.join('\n')
  if (military || general) {
    const type = military ? '입대휴학' : '일반휴학'
    return '「' + doc.title + '」에서 ' + type + ' 신청 기간을 확인하지 못했어요. 아래 원문을 확인해 주세요.'
  }
}

function details(lines: string[], question: string) {
  const facts: { kind: number; text: string; score: number }[] = []
  for (const [i, line] of lines.entries()) {
    const text = line.replace(section, '')
    const parts = text.match(/^(?:\(([^()]{2,24})\)|([^:：]{2,30})[:：])\s*(.+)$/)
    const label = (parts?.[1] ?? parts?.[2] ?? text).trim()
    if (label.length > 30 || /\d$|안내$|학년도|로 구성|<|>/.test(label)) continue
    const key = label.replace(/\s/g, '')
    const kind = fields.findIndex(f => f.label.test(key) && (!f.date || !/대상|방법|자격|서류|접수처/.test(key)))
    if (kind < 0) continue
    let value = parts?.[3]?.trim()
    if (!value && /(?:기간|일정|일시|대상|방법|장소|일자)$/.test(key) && !section.test(lines[i + 1] ?? '')) value = lines[i + 1]
    if (!value || value.length > 116 || value.length < 4 || /아래|다음과|붙임|첨부|^https?:|로 구성|^<|^반환기준일|^구분|☎|(?:8075|750)-|미리보기/.test(value)) continue
    if (fields[kind].date && !/\d{1,2}\s*(?:[.\/월일시:]|-)\s*\d|상시/.test(value)) continue
    if (!fields[kind].date && /^(구\s*분|비\s*고|신청기간|일정|신청대상)$/.test(value)) continue
    const score = (fields[kind].want.test(question) ? 10 : 0) +
      (/신청기간|접수기간|정정기간|신청방법|성적공시|훈련일정|납부기간/.test(key) ? 3 : 0) +
      (kind === 0 ? 2 : 0)
    const detail = value.replace(/[’'](\d\d)\.\s*(?=\d)/g, '20$1.').replace(/(\d)\.\s+(?=\d)/g, '$1.')
    facts.push({ kind, text: label.replace(/^입 사 비$/, '입사비') + '  ' + detail, score })
  }
  const ordered = facts.sort((a, b) => b.score - a.score)
  return ordered.filter((fact, i) => ordered.findIndex(f => f.kind === fact.kind) === i)
    .slice(0, 2).map(f => f.text)
}

// 혼동을 막기 위해 다른 모집 회차나 다른 공지에서 빈 항목을 보충하지 않는다.
export function noticeAnswer(question: string, doc: Doc, source: Source, chung = false) {
  const lines = doc.text.split('\n').map(cleanLine).filter(Boolean)
  const heading = '「' + [...new Set(source.title.split(' · '))].join(' · ') + '」'
  if (/전화|연락처|문의처/.test(question)) {
    return source.ask.length
      ? heading + '에 적힌 문의처는 ' + source.ask.map(a => a.text).join(', ') + '입니다.'
      : heading + '에서 문의 번호를 확인하지 못했어요. 아래 원문을 확인해 주세요.'
  }
  if (/생활관/.test(doc.title) && /관생모집/.test(doc.title)) {
    const schedule = dormSchedule(lines, question)
    const method = lines.find(l => /신청방법\s*[:：]/.test(l))?.split(/[:：]/).slice(1).join(':').trim()
    if (/발표|입사일/.test(question)) return heading + '의 모집일정 표에서 학생 구분에 맞는 합격자 발표일과 입사일을 확인해 주세요.'
    if (schedule && !/얼마|요금|비용|입사비|자격|대상|발표|입사일/.test(question)) {
      const path = method?.includes('→') ? method.replace('학교홈페이지로그인', '학교 홈페이지 로그인') : ''
      return [heading + '의 신청 기간이에요.', schedule, path && '신청 경로  ' + path].filter(Boolean).join('\n')
    }
  }
  if (/환불/.test(question) && /환불/.test(doc.title)) {
    const rule = lines.find(l => /^환불자는/.test(l) && l.length < 160)
    if (rule) return heading + '에 따르면 다음과 같아요.\n' + rule
  }
  if (/통학버스|스쿨버스/.test(doc.title) && lines.some(l => /노선 시간표/.test(l)))
    return heading + '에는 등교와 하교 시간표가 나뉘어 있어요. 아래 공지의 ‘등·하교 노선 시간표’에서 이용할 노선의 출발 시간과 타는 곳을 확인해 주세요.'
  if (/증명서발급/.test(doc.title)) {
    const office = lines.find(l => chung ? /^충청(국제)?캠퍼스/.test(l) : /^고양(창의)?캠퍼스/.test(l))
    const certificate = lines.find(l => l.includes(' : ') && question.includes(l.split(' : ')[0]))
    if (office) return [heading + '에 나온 발급 창구예요.', office, certificate].filter(Boolean).join('\n')
  }
  if (/^졸업 ·/.test(doc.title)) {
    const requirements = lines.find(l => l.startsWith('졸업사정은'))
    if (requirements) return heading + '에 나온 졸업 기준이에요.\n' + requirements
  }
  if (/분할 납부/.test(doc.title)) {
    const n = lines.findIndex(l => /^분납 \d+차$/.test(l))
    if (n > 0 && /^20\d\d\./.test(lines[n + 1]) && /^매일/.test(lines[n + 2]))
      return heading + '의 납부 일정이에요.\n' + lines.slice(n, n + 3).join(' ')
  }
  const facts = details(lines, question)
  if (facts.length) return heading + '에서 확인한 내용이에요.\n' + facts.join('\n')
  if (/첨부파일|다운로드|\.pdf|\.hwp/i.test(doc.text) && !lines.some(l => l.length > 15 && !/\.(pdf|hwp|doc|zip|xlsx)|다운로드/i.test(l)))
    return heading + ' 본문에는 세부 내용이 없어요. 아래 원문에서 첨부파일을 확인해 주세요.'
  const sentence = lines.find(l => l.length >= 12 && l.length <= 135 && /(?:니다|세요|한다|있음|바람)[.!]?$/.test(l)
    && /신청|제출|지원|모집|운영|선발|참여|발표|확인|대상|필요|접수|변경|심사|이용|교육|등록/.test(l) && !/감사|수고|축하|아래|다음과|(?:8075|750)-|https?:|다운로드|미리보기/.test(l))
  return sentence ? heading + '에 이렇게 안내돼 있어요.\n“' + sentence + '”'
    : heading + '에서 세부 내용을 정확히 확인하기 어려워요. 아래 원문을 확인해 주세요.'
}
