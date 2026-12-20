import type { NoticeDates } from './account/alerts.ts'

export type Contact = {
  id: string
  name: string
  detail?: string
  phone: string
  dial: string
  campus: 'goyang' | 'chungcheong' | 'national'
  source: string
  checkedAt: string
  note?: string
  majors?: string[]
}

export type Evidence = { url: string; title: string; checkedAt: string }

export type Topic = {
  id: string
  label: string
  // 그 부서가 맡는 일. 의미 매칭에서 질문과 비교한다.
  description: string
  keywords: string[]
  contacts: string[]
  evidence: Evidence[]
  verified: boolean
  link?: { href: string; label: string }
}

export type TopicData = {
  crisis: { keywords: string[]; contacts: string[]; evidence: Evidence[] }
  topics: Topic[]
}

// board: 게시판 이름(학사공지 등). 안내 페이지는 '학교 안내'.
// vectors: chunk(text) 조각마다 e5 벡터(Float32, base64). npm run embed가 붙인다.
export type Doc = { url: string; title: string; date: string; dept?: string; board?: string; fetchedAt: string; text: string; poster?: string; listTitle?: string; vectors?: string[] }
export type Corpus = { builtAt: string; docs: Doc[] }
// ask: 공지 본문에서 캠퍼스별 문의 번호가 적힌 줄과 통화할 번호.
export type Ask = { text: string; dial: string }
export type Source = { url: string; title: string; date: string; board?: string; excerpt: string; ask: Ask[]; dates?: NoticeDates }

export type TopicReply =
  | { state: 'decided'; id: string; label: string; verified: boolean; contacts: Contact[]; evidence: Evidence[]; link?: Topic['link'] }
  | { state: 'ambiguous'; options: { id: string; label: string }[] }
  | { state: 'none' }

export type PreviousTurn = { question: string; url: string; topic?: string }

export type ChatReply = {
  feedbackId?: string
  historyFailed?: boolean
  generated?: boolean
  prompts?: string[]
  inquiry?: string
  crisis: Contact[] | null
  topic: TopicReply
  majors: Contact[]
  sources: Source[]
  fallback: Contact
  answer: string | null
}
