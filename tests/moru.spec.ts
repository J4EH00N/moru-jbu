import { test, expect, type Locator } from '@playwright/test'

const imageSource = (image: Locator) =>
  expect.poll(() => image.evaluate((el: HTMLImageElement) => el.currentSrc))

test('모루 로고는 환영 화면과 검색 중에만 움직이고 동작 줄이기를 따른다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const welcome = page.locator('picture img[width="72"]')
  const still = /moru-orb[^/]*\.png$/
  const moving = /moru-orb[^/]*\.webp$/
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('picture img')).toHaveCount(1)
  await expect(page.getByRole('banner')).toHaveCount(0)
  await imageSource(welcome).toMatch(moving)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await imageSource(welcome).toMatch(still)
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/chat', async route => {
    await gate
    await route.continue()
  })
  const answer = page.locator('picture img[width="28"]').first()
  await page.getByRole('button', { name: '기숙사', exact: true }).click()
  try {
    await imageSource(answer).toMatch(moving)
  } finally {
    release()
  }
  await imageSource(answer).toMatch(still)
})
