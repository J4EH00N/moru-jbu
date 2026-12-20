// 대화 기록 DB의 char_length(question)와 같은 단위로 센다.
export const MAX_QUESTION_LENGTH = 4096
export const questionLength = (text: string) => Array.from(text.trim()).length
export const questionLimitMessage = '질문은 ' + MAX_QUESTION_LENGTH.toLocaleString('ko-KR') + '자까지 보낼 수 있어요.'
