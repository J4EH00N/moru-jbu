import { test, expect, type Locator } from '@playwright/test'

const imageSource = (image: Locator) =>
  expect.poll(() => image.evaluate((el: HTMLImageElement) => el.currentSrc))

test('첫 화면에는 한글 글꼴 일부와 압축된 로고만 내려받는다', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('/')
  await page.getByRole('heading', {level:1}).waitFor()
  const sizes = await page.evaluate(async () => {
    await document.fonts.ready
    const logo = document.querySelector<HTMLImageElement>('main picture img')!
    await logo.decode()
    const files = performance.getEntriesByType('resource') as PerformanceResourceTiming[]
    return {
      fonts: files.filter(file => file.name.endsWith('.woff2')).reduce((sum, file) => sum + file.encodedBodySize, 0),
      logo: files.find(file => file.name === logo.currentSrc)?.encodedBodySize,
    }
  })
  expect(sizes.fonts).toBeGreaterThan(0)
  expect(sizes.fonts).toBeLessThan(1_000_000)
  expect(sizes.logo).toBeGreaterThan(0)
  expect(sizes.logo).toBeLessThan(500_000)
})

test('밝은 테마의 큰 제목은 그라데이션의 각 색상에서 대비가 3대 1 이상이다', async ({page}) => {
  await page.emulateMedia({colorScheme:'light'})
  await page.goto('/')
  const gradient = await page.locator('h1 .animate-aurora').evaluate(el => getComputedStyle(el).backgroundImage)
  const stops = [...gradient.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)]
  expect(stops.length).toBeGreaterThan(1)
  const linear = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  const background = linear(251 / 255) // 밝은 테마에서 합성된 배경색 #fbfbfb
  for (const stop of stops) {
    const [r,g,b] = stop.slice(1).map(channel => linear(Number(channel) / 255))
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
    expect((background + 0.05) / (luminance + 0.05), stop[0]).toBeGreaterThanOrEqual(3)
  }
})

test('검색이 끝나면 로고가 멈추고 첫 공지가 보인다', async ({ page }) => {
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
  const loading = page.getByText('학교 공지와 문의처를 찾고 있어요')
  const answer = page.locator('picture img[width="28"]').first()
  await page.getByRole('button', { name: '기숙사', exact: true }).click()
  try {
    await expect(loading).toBeVisible()
    await imageSource(answer).toMatch(moving)
  } finally {
    release()
  }
  await imageSource(answer).toMatch(still)
  await expect(loading).toBeHidden()
  const notices = page.getByRole('region', { name: '관련 공지' })
  await expect(notices.getByRole('link').first()).toBeInViewport()
})
