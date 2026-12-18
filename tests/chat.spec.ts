import { expect, test } from '@playwright/test'

const ask = async (page: import('@playwright/test').Page, question: string) => {
  await page.getByRole('textbox', { name: '질문 입력' }).fill(question)
  await page.getByRole('button', { name: '보내기' }).click()
}

test('질문하면 연락처 카드, tel 링크, 학교 자료가 나온다', async ({ page }) => {
  await page.goto('/')
  await ask(page, '기숙사 전화번호 알려줘')
  await expect(page.getByRole('link', { name: '전화 걸기' }).first()).toHaveAttribute('href', 'tel:031-8075-1273')
  await expect(page.getByRole('region', { name: '관련 공지' }).getByRole('link').first()).toHaveAttribute('href', /joongbu\.ac\.kr/)
})

test('추천 질문 칩을 누르면 답이 나온다', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '기숙사' }).click()
  await expect(page.getByText('031-8075-1273', { exact: true })).toBeVisible()
})

test('관련 공지가 연락처보다 먼저 나오고 공지에 적힌 고양 번호로 전화할 수 있다', async ({ page }) => {
  await page.goto('/')
  await ask(page, '휴학 신청 언제야')
  const notices = page.getByRole('region', { name: '관련 공지' })
  await expect(notices.getByRole('link', { name: '교무과 031-8075-1025 전화 걸기' })).toHaveAttribute('href', 'tel:031-8075-1025')
  const more = page.getByText('추가 문의처')
  await expect(more).toBeVisible()
  expect((await notices.boundingBox())!.y).toBeLessThan((await more.boundingBox())!.y)
})

test('같은 부서 번호는 카드 하나로 묶고 범위 대신 실제 번호만 보여 준다', async ({ page }) => {
  await page.goto('/')
  await ask(page, '도서관 책 반납')
  await expect(page.getByRole('link', { name: '대출·반납 전화 걸기' })).toHaveAttribute('href', 'tel:031-8075-1092')
  await expect(page.getByRole('button', { name: '번호 복사' })).toHaveCount(1)
  await expect(page.getByText('031-8075-1089', { exact: true })).toBeVisible()
  await expect(page.getByText('1089~91')).toHaveCount(0)
  await expect(page.getByText('근거')).toHaveCount(0)
})

test('모르는 질문에는 대표전화가 나온다', async ({ page }) => {
  await page.goto('/')
  await ask(page, '오늘 점심 뭐 먹지')
  await expect(page.getByText('031-8075-1000')).toBeVisible()
})

test('빈 입력은 보내지 않는다', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: '보내기' })).toBeDisabled()
})

test('첫 화면에서 바로 질문할 수 있다', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: '질문 입력' })).toBeEditable()
})
