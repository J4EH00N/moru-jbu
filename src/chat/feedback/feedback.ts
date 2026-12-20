export const feedbackReasons = {
  schedule: '기간이나 대상이 달라요',
  contact: '연락처가 틀려요',
  source: '관련 없는 공지예요',
  unclear: '설명이 부족해요',
  other: '기타',
} as const

export type FeedbackReason = keyof typeof feedbackReasons
export type Vote = { rating: 'up' } | { rating: 'down'; reason: FeedbackReason; note: string; sharedQuestion?: string }
export const feedbackNoteLimit = 200
