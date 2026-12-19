import { expect, test, type Page } from '@playwright/test'

async function choose(page: Page, label: string) {
  await page.getByRole('button', { name: '테마 설정' }).click()
  await page.getByRole('menuitemradio', { name: label, exact: true }).click()
}

test('비회원도 기기 설정을 따르거나 직접 선택한 테마를 유지할 수 있다', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  const html = page.locator('html')
  const trigger = page.getByRole('button', { name: '테마 설정' })
  await expect(trigger).toBeVisible()
  await expect(html).toHaveCSS('color-scheme', 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(html).toHaveCSS('color-scheme', 'light')
  await choose(page, '다크')
  await page.reload()
  await expect(trigger).toBeVisible()
  await expect(html).toHaveCSS('color-scheme', 'dark')
  await trigger.press('Enter')
  await expect(page.getByRole('menuitemradio', {name:'다크'})).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await choose(page, '라이트')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(html).toHaveCSS('color-scheme', 'light')
  await choose(page, '시스템 설정')
  await expect(html).toHaveCSS('color-scheme', 'dark')
})

test('브라우저 저장소가 차단돼도 현재 탭에서는 테마를 바꿀 수 있다', async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError') } })
  })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
  await choose(page, '라이트')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
})

test('앱이 로드되기 전에도 저장된 어두운 배경을 표시한다', async ({page}) => {
  await page.emulateMedia({ colorScheme:'light' })
  await page.goto('/')
  await choose(page, '다크')
  await page.route('**/assets/*.js', route => route.abort())
  await page.reload()
  await expect(page.locator('#root')).toBeEmpty()
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(23, 23, 23)')
  await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', '#171717')
})

test('테마를 바꿔도 대화와 작성 중인 질문, 입력창 위치를 유지한다', async ({page}) => {
  await page.emulateMedia({ colorScheme:'light', reducedMotion:'reduce' })
  await page.goto('/')
  await page.getByRole('button', {name:'기숙사', exact:true}).click()
  const copy = page.getByRole('button', {name:'답 복사'})
  await copy.scrollIntoViewIfNeeded()
  const input = page.getByRole('textbox', {name:'질문 입력'})
  await input.fill('신청은 어디에서 해?')
  const before = await input.boundingBox()
  await choose(page, '다크')
  await expect(input).toHaveValue('신청은 어디에서 해?')
  await expect(copy).toBeInViewport()
  await expect(page.locator('.chat-notices [data-slot=card]').first()).toHaveCSS('background-color','rgb(33, 33, 33)')
  expect(await input.boundingBox()).toEqual(before)
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(page.viewportSize()!.height)
})
