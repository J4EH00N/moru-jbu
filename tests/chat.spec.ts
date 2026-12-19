import { expect, test } from '@playwright/test'

const ask = async (page: import('@playwright/test').Page, question: string) => {
  await page.getByRole('textbox', { name: '질문 입력' }).fill(question)
  await page.getByRole('button', { name: '보내기' }).click()
}

test('모루 소개 링크는 넓은 화면의 오른쪽, 모바일 첫 화면의 추천 질문 아래에 나온다', async ({page, isMobile}) => {
  await page.goto('/')
  const link = page.getByRole('link', {name:'모루 소개 (새 탭)'})
  await expect(link).toHaveCount(1)
  await expect(link).toHaveAttribute('href', /^https?:\/\//)
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toBeInViewport()
  const above = isMobile ? page.getByRole('button', {name:'기숙사', exact:true})
    : page.getByRole('navigation', {name:'학교 바로가기'})
  const box = (await above.boundingBox())!
  expect((await link.boundingBox())!.y).toBeGreaterThanOrEqual(box.y + box.height)
})

test('넓은 화면에서만 오른쪽 장학 배너 아래에 학교 바로가기를 둔다', async ({ page, isMobile }) => {
  await page.goto('/')
  const links = page.getByRole('navigation', { name: '학교 바로가기', includeHidden: true })
  const banner = page.getByRole('complementary', { name: '학교 소식', includeHidden: true })
  const input = page.getByRole('textbox', { name: '질문 입력' })
  await expect(input).toBeVisible()
  if (isMobile) {
    await expect(links).toBeHidden()
    await expect(banner).toBeHidden()
    return
  }
  await expect(links.getByRole('link')).toHaveCount(4)
  await expect(banner.getByRole('link')).toHaveAttribute('href', /joongbu\.ac\.kr\/board\.es\?mid=a10302000000/)
  const shortcuts = (await links.boundingBox())!
  const right = (await banner.boundingBox())!
  const center = (await input.boundingBox())!
  const theme = (await page.locator('.moru-theme-trigger').boundingBox())!
  expect(page.viewportSize()!.width - (right.x + right.width)).toBe(16)
  expect(theme.x + theme.width).toBe(right.x + right.width)
  expect(shortcuts.x).toBe(right.x)
  expect(shortcuts.y).toBeGreaterThanOrEqual(right.y + right.height)
  expect(right.x).toBeGreaterThan(center.x + center.width)
  await ask(page, '기숙사')
  await page.getByRole('button', { name: '답 복사' }).scrollIntoViewIfNeeded()
  expect(await links.boundingBox()).toEqual(shortcuts)
  expect(await banner.boundingBox()).toEqual(right)
})

test('질문하면 연락처 카드, tel 링크, 학교 자료가 나온다', async ({ page }) => {
  await page.goto('/')
  await ask(page, '기숙사 전화번호 알려줘')
  await expect(page.getByRole('link', { name: '전화 걸기' }).first()).toHaveAttribute('href', 'tel:031-8075-1273')
  await expect(page.getByRole('region', { name: '관련 공지' }).getByRole('link').first()).toHaveAttribute('href', /joongbu\.ac\.kr/)
})

test('답변마다 한국 시각을 표시하고 복사 아이콘으로 해당 답만 복사한다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-18T23:22:00+09:00'))
  await page.goto('/')
  await page.evaluate(() => {
    navigator.clipboard.writeText = async text => { document.body.dataset.copied = text }
  })
  await ask(page, '기숙사')
  const times = page.locator('time')
  await expect(times).toHaveText('오후 11:22')
  await page.clock.setFixedTime(new Date('2026-12-18T23:23:00+09:00'))
  await ask(page, '휴학 신청 언제야')
  await expect(times).toHaveText(['오후 11:22', '오후 11:23'])

  const copy = page.getByRole('button', { name: '답 복사', exact: true })
  await expect(copy.first()).toHaveText('')
  await expect(copy.first().locator('svg')).toBeVisible()
  await copy.first().click()
  await expect(page.locator('body')).toHaveAttribute('data-copied', /고양 학생생활관 관생모집 안내/)
  await expect(copy.first()).toHaveAttribute('data-copied', 'true')
  await expect(copy.last()).not.toHaveAttribute('data-copied', 'true')
  await expect(copy.first()).not.toHaveAttribute('data-copied', 'true')
})

test('클립보드가 없거나 차단되면 복사 실패를 알리고 다시 시도할 수 있다', async ({ page }) => {
  await page.goto('/')
  await ask(page, '기숙사 전화번호 알려줘')
  const phone = page.getByRole('button', {name:'번호 복사'}).first()
  const answer = page.getByRole('button', {name:'답 복사'})
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {configurable:true, value:undefined}))
  await phone.click()
  await expect(page.getByText('복사하지 못했어요.')).toBeInViewport()
  await expect(page.getByText('복사됨', {exact:true})).toHaveCount(0)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{
      writeText: async () => { throw new DOMException('Denied','NotAllowedError') },
    }})
  })
  await answer.click()
  await expect(page.getByText('복사하지 못했어요.').last()).toBeInViewport()
  await expect(answer).not.toHaveAttribute('data-copied','true')
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { document.body.dataset.copied = text } })
  await answer.click()
  await expect(answer).toHaveAttribute('data-copied','true')
  await phone.click()
  await expect(page.getByText('복사됨', {exact:true})).toBeVisible()
  await expect(page.locator('body')).toHaveAttribute('data-copied', '031-8075-1273')
})

test('긴 대화를 끝까지 내려도 입력창 아래로 페이지가 스크롤되지 않는다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const input = page.getByRole('textbox', { name: '질문 입력' })
  const inputTop = await input.evaluate(el => el.getBoundingClientRect().top)
  const copy = page.getByRole('button', { name: '답 복사', exact: true })
  await ask(page, '기숙사')
  await expect(copy).toHaveCount(1)
  await ask(page, '휴학 신청 언제야')
  await expect(copy).toHaveCount(2)
  await copy.last().scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect(copy.last()).toBeInViewport()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  expect(await input.evaluate(el => el.getBoundingClientRect().top)).toBe(inputTop)
})

test('심리 상담 답변에는 추천 질문 제목 없이 버튼만 나온다', async ({ page }) => {
  await page.goto('/')
  await ask(page, '심리 상담')
  const prompts = page.getByRole('region', { name: '추천 질문' })
  await expect(prompts.getByRole('button')).toHaveText(['심리 상담 예약', '집단 상담', '심리 검사'])
  await expect(prompts).not.toContainText('관련 질문')
})

test('추천 질문 칩을 누르면 답이 나온다', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '기숙사' }).click()
  await expect(page.getByRole('link', { name: '고양 학생생활관 관생모집 안내' })).toBeVisible()
  await page.getByRole('button', { name: '기숙사 환불 규정' }).click()
  const notices = page.getByRole('region', { name: '관련 공지' })
  await expect(notices).toHaveCount(2)
  await expect(notices.last()).toContainText('학생생활관 환불 규정')
  await expect(notices.last()).not.toContainText('관생모집')
  await expect(page.getByText('031-8075-1273', { exact: true }).last()).toBeVisible()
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

test('4,096자를 넘기면 원문을 보존하고 줄인 뒤에는 마지막 질문까지 전송한다', async ({page}) => {
  const sent: string[] = []
  await page.route('**/api/chat', route => {
    sent.push(route.request().postDataJSON().question)
    return route.continue()
  })
  await page.goto('/')
  const input = page.getByRole('textbox', {name:'질문 입력'})
  const button = page.getByRole('button', {name:'보내기'})
  const limit = '가'.repeat(4092) + '\n기숙사'
  await input.fill(limit + '?')
  await expect(button).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('4,096자')
  await input.press('Enter')
  await expect(input).toHaveValue(limit + '?')
  expect(sent).toEqual([])
  await input.fill(limit)
  await expect(button).toBeEnabled()
  await button.click()
  await expect(page.getByRole('button', {name:'답 복사'})).toBeVisible()
  expect(sent).toEqual([limit])
  await expect(page.getByRole('region', {name:'관련 공지'})).toContainText('학생생활관')
  expect(await page.locator('.moru-viewport').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
})

test('입력창이 여러 줄로 늘어나도 전송 아이콘은 오른쪽 아래에 남는다', async ({ page }) => {
  await page.goto('/')
  const input = page.getByRole('textbox', { name: '질문 입력' })
  const send = page.getByRole('button', { name: '보내기' })
  await expect(input).toBeEditable()
  await expect(input).toHaveAttribute('placeholder', '모루에게 물어보세요')
  await expect(send.locator('svg')).toBeVisible()
  const single = (await input.boundingBox())!
  const button = (await send.boundingBox())!
  await input.fill('기숙사에 신청하려고 해요.\n신청 기간과 준비할 서류를 알려주세요.')
  await expect(send).toBeEnabled()
  const multi = (await input.boundingBox())!
  expect(multi.height).toBeGreaterThan(single.height)
  expect(multi.x + multi.width).toBeLessThan(button.x)
  expect(await send.boundingBox()).toEqual(button)
  await input.fill('신청 기간과 제출 서류를 알려주세요.\n'.repeat(8))
  expect(await input.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  expect(await send.boundingBox()).toEqual(button)
  await input.clear()
  expect(await input.boundingBox()).toEqual(single)
})

test('도서관 공지가 없을 때도 후속 질문을 눌러 문의 문장을 확인한다', async ({ page }) => {
  await page.goto('/')
  await ask(page, '도서관')
  await page.getByRole('button', { name: '열람실 좌석' }).click()
  await expect(page.getByText(/열람실 좌석은 어떻게 예약하나요/)).toBeVisible()
  await expect(page.getByRole('region', { name: '관련 공지' })).toHaveCount(0)
})

test('대출은 먼저 주제를 고른 다음 세부 질문으로 이어진다', async ({ page }) => {
  await page.goto('/')
  await ask(page, '대출')
  await page.getByRole('button', { name: '등록금·학자금 대출' }).click()
  await expect(page.getByRole('button', { name: '등록금 분할 납부' })).toBeVisible()
})

test('빠른 검색은 진행 표시 후 첫 공지부터 순서대로 보여 준다', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    document.addEventListener('click', () => performance.mark('question'), { once: true, capture: true })
    const observer = new MutationObserver(() => {
      for (const [name, selector] of [['pending', '.search-dots'], ['results', '.chat-notices']]) {
        if (!performance.getEntriesByName(name).length && document.querySelector(selector)) performance.mark(name)
      }
      if (document.querySelector('.chat-notices')) observer.disconnect()
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })
  await page.getByRole('button', { name: '기숙사' }).click()
  const first = page.getByRole('region', { name: '관련 공지' }).getByRole('link').first()
  await expect(first).toBeInViewport()
  const timing = await page.evaluate(() => {
    const time = (name: string) => performance.getEntriesByName(name)[0].startTime
    const cards = [...document.querySelectorAll('.chat-notices > div')]
    return {
      pending: Math.round(time('pending') - time('question')),
      results: Math.round(time('results') - time('question')),
      delays: cards.map(card => parseFloat(getComputedStyle(card).animationDelay)),
    }
  })
  console.log('chat timing (ms), card delays (s)', timing)
  expect(timing.results - timing.pending).toBeGreaterThan(200)
  expect(timing.delays[1]).toBeGreaterThan(timing.delays[0])
})

test('동작 줄이기, 긴 응답, 위기 안내에는 연출을 생략한다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await ask(page, '기숙사')
  await expect(page.getByRole('region', { name: '관련 공지' })).toBeVisible()
  await expect(page.locator('.chat-reveal')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await ask(page, '죽고 싶어')
  await expect(page.getByText('109', { exact: true })).toBeVisible()
  await expect(page.locator('.chat-reveal')).toHaveCount(0)
  await page.route('**/api/chat', async route => {
    await new Promise(resolve => setTimeout(resolve, 700))
    await route.continue()
  })
  await ask(page, '휴학')
  await expect(page.getByRole('region', { name: '관련 공지' })).toHaveCount(2)
  await expect(page.locator('.chat-reveal')).toHaveCount(0)
})

test('첫 공지에서 뽑은 답변을 카드 위에 표시하고 팩스는 전화 링크로 만들지 않는다', async ({ page }) => {
  await page.goto('/')
  await ask(page, '기숙사')
  const answer = page.getByRole('status').filter({ hasText: '2027.02.04.' })
  const cards = page.getByRole('region', { name: '관련 공지' })
  await expect(answer).toBeVisible()
  await expect(cards).toBeVisible()
  expect((await answer.boundingBox())!.y).toBeLessThan((await cards.boundingBox())!.y)
  await expect(page.locator('a[href="tel:031-8075-1277"]')).toHaveCount(0)
  await expect(cards).not.toContainText('***')
  await expect(cards).not.toContainText('1273~6')
})

test('후속 질문은 직전 자료를 이어 보고, AI가 쓴 답변에만 표시한다', async ({ page }) => {
  await page.goto('/')
  await ask(page, '기숙사')
  await expect(page.getByRole('region', { name: '관련 공지' })).toBeVisible()
  const second = page.waitForRequest('**/api/chat')
  await ask(page, '그럼 언제까지야?')
  const req = await second
  expect(req.postDataJSON().previous).toMatchObject({ question: '기숙사', topic: 'dorm' })
  const result = page.getByRole('region', { name: '관련 공지' })
  await expect(result).toHaveCount(2)
  await expect(result.last()).toContainText('학생생활관 관생모집')
  await expect(page.getByText(/모루 AI 요약/)).toHaveCount(0)
  await ask(page, '전화번호는?')
  await expect(page.getByText(/적힌 문의처는.*031-8075-1273/)).toBeVisible()
  await ask(page, '휴학 문의처는?')
  await expect(page.getByText(/적힌 문의처는.*031-8075-1025/)).toBeVisible()
})
