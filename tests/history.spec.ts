import { mockGoogle, submitLogin } from './school-login.ts'
import { expect, test, type Page } from '@playwright/test'

async function mockAccount(page: Page, historyEnabled = true) {
  const user = {
    id: 'student', email: 'student@jmail.ac.kr', configured: true, historyEnabled,
    campus: '고양창의캠퍼스', grade: '3', group: '재학생', cohort: 2024, interests: [], major: '정보보호학전공',
  }
  let records = [
    {id: 2, created: Date.now(), question: '방학 중 잔류 신청', answer: '학생생활관으로 문의하세요.\nhttps://www.joongbu.ac.kr/notice'},
    {id: 1, created: Date.now() - 86400000, question: '교내 장학금', answer: '장학 공지를 확인하세요.'},
  ]
  await mockGoogle(page,user)
  await page.route('**/api/alerts', route => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      if (body.action === 'deleteHistory') records = records.filter(item => !body.all && item.id !== body.id)
    }
    return route.fulfill({json: {user, alerts: [], subscriptions: [], recommendations: []}})
  })
  await page.route('**/api/alerts/history', route => route.fulfill({json: records}))
  await page.route('**/api/chat', route => {
    if (route.request().headers().authorization) {
      records.unshift({id: 3, question: route.request().postDataJSON().question, answer: '학사 공지를 확인하세요.', created: Date.now()})
    }
    return route.fulfill({json: {
      topic: {state: 'ambiguous', options: []}, sources: [], majors: [], fallback: {dial: '000'}, answer: '학사 공지를 확인하세요.',
    }})
  })
}

async function signIn(page: Page, historyEnabled = true) {
  await mockAccount(page, historyEnabled)
  await submitLogin(page)
  await expect(page.getByRole('button',{name:'내 프로필'})).toBeVisible()
  await expect(page.getByRole('dialog')).toBeHidden()
}

test('로그인 설정을 불러오지 못하면 초안을 유지하고 자동으로 다시 연결한다', async ({page}) => {
  await mockAccount(page)
  await page.route('**/api/alerts/config', route => route.fulfill({status:503}), {times:1})
  await page.goto('/')
  await expect(page.getByRole('button', {name:'로그인 다시 연결'})).toBeVisible()
  const composer = page.getByRole('textbox', {name:'질문 입력'})
  await composer.fill('신청 기한')
  await expect(page.getByRole('button', {name:'로그인',exact:true})).toBeVisible()
  await expect(composer).toHaveValue('신청 기한')
})

test('알림 조회 실패 후 창을 다시 열거나 다시 시도하면 즉시 새로 요청한다', async ({page}) => {
  await mockAccount(page)
  await page.route('**/api/alerts', route => route.fulfill({status:503}), {times:2})
  await submitLogin(page)
  const dialog = page.getByRole('dialog')
  const retry = dialog.getByRole('button', {name:'다시 시도'})
  await expect(retry).toBeVisible()
  await dialog.getByRole('button', {name:'닫기'}).click()
  await expect(dialog).toBeHidden()
  const nextRequest = page.waitForRequest('**/api/alerts', {timeout:3000})
  await page.getByRole('button', {name:'내 프로필'}).click()
  await nextRequest
  await expect(retry).toBeVisible()
  await retry.click()
  await expect(dialog.getByRole('button', {name:'변경 사항 저장'})).toBeVisible()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
})

test('기록을 펼쳐서 검색하고 원문을 확인해도 작성 중인 질문과 대화 위치가 유지된다', async ({page, isMobile}) => {
  await signIn(page)
  const trigger = page.getByRole('button', {name:'대화 기록'})
  const panel = page.getByRole('complementary', {name:'대화 기록'})
  const input = page.getByRole('textbox', {name:'질문 입력'})
  await expect(trigger).toHaveText('')
  await expect(trigger.locator('svg')).toBeVisible()
  await expect(trigger).toHaveAttribute('aria-expanded', String(!isMobile))
  await input.fill('작성 중인 질문')
  const initial = await input.boundingBox()
  if (isMobile) await trigger.click()
  await expect(panel).toBeInViewport({ratio:1})
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const box = (await panel.boundingBox())!
  const viewport = (await page.locator('.moru-center').first().boundingBox())!
  expect(box.x).toBe(0)
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.x)
  expect(await input.boundingBox()).toEqual(initial)
  await panel.getByRole('searchbox').fill('학생생활관')
  await expect(panel.locator('summary')).toHaveCount(1)
  await panel.getByText('방학 중 잔류 신청').click()
  await expect(panel.getByRole('link', {name:'원문 보기'})).toHaveAttribute('href','https://www.joongbu.ac.kr/notice')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(panel).toBeHidden()
  expect(await input.boundingBox()).toEqual(initial)
  await expect(input).toHaveValue('작성 중인 질문')
  await trigger.click()
  await expect(panel.getByRole('searchbox')).toHaveValue('학생생활관')
  await expect(panel.getByRole('link', {name:'원문 보기'})).toBeVisible()
  if (isMobile) await page.getByRole('button', {name:'기록 접기'}).click()
  else await trigger.click()
  await expect(panel).toBeHidden()
  await expect(page.locator('#moru-history')).not.toBeInViewport()
})

test('모바일 브라우저에서 상단 메뉴를 가깝게 두고 시스템 버튼 위에 입력창 여백을 남긴다', async ({page, browserName, isMobile}) => {
  test.skip(!isMobile || browserName !== 'chromium', '모바일 크로미움에서 기기 안전 영역을 재현한다')
  await page.setViewportSize({width:412, height:800})
  await signIn(page)
  const session = await page.context().newCDPSession(page)
  const profile = page.getByRole('button', {name:'내 프로필'})
  const composer = page.getByRole('form', {name:'모루에 질문하기'})
  for (const insets of [{top:36, bottom:48}, {top:0, bottom:0}]) {
    await session.send('Emulation.setSafeAreaInsetsOverride', {insets})
    expect((await profile.boundingBox())!.y).toBe(8)
    const box = (await composer.boundingBox())!
    expect(800 - box.y - box.height - insets.bottom).toBe(16)
  }
  await page.setViewportSize({width:390, height:354})
  await page.getByRole('textbox', {name:'질문 입력'}).fill('기숙사\n신청 방법')
  const compact = (await composer.boundingBox())!
  expect(354 - compact.y - compact.height).toBe(8)
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(354)
})

test('넓은 화면에서 대화와 입력창은 양쪽 패널 사이에 중앙 정렬되고 하단 버튼의 높이가 맞는다', async ({page, isMobile}) => {
  const size = isMobile ? {width:1200, height:550} : {width:1920, height:1080}
  await page.setViewportSize(size)
  await signIn(page)
  const panel = page.getByRole('complementary', {name:'대화 기록'})
  const trigger = page.getByRole('button', {name:'대화 기록'})
  const composer = page.getByRole('form', {name:'모루에 질문하기'})
  const send = composer.getByRole('button', {name:'보내기'})
  const settings = panel.getByRole('button', {name:'기록 저장 켜짐'})
  const remove = panel.getByRole('button', {name:'전체 삭제'})
  await expect(remove).toBeVisible()
  const bounds = (await panel.boundingBox())!
  expect(bounds.x).toBe(0)
  expect(bounds.height).toBe(size.height)
  expect((await trigger.boundingBox())!.x).toBeLessThan(16)
  const right = (await page.locator('.campus-side').boundingBox())!
  for (const item of [page.locator('main.moru-center'), page.locator('main picture'), composer]) {
    const box = (await item.boundingBox())!
    const leftGap = box.x - (bounds.x + bounds.width)
    const rightGap = right.x - (box.x + box.width)
    expect(leftGap).toBeGreaterThan(0)
    expect(leftGap).toBeCloseTo(rightGap, 0)
  }
  const centerY = async (button: typeof send) => {
    const box = (await button.boundingBox())!
    return box.y + box.height / 2
  }
  const baseline = await centerY(send)
  const list = panel.locator('.moru-history-list')
  const listBounds = await list.boundingBox()
  for (const draft of ['기숙사', '입사 신청 기간과 방법\n'.repeat(6)]) {
    await composer.getByRole('textbox').fill(draft)
    expect(await centerY(settings)).toBeCloseTo(baseline, 0)
    expect(await centerY(remove)).toBeCloseTo(baseline, 0)
    expect(await centerY(send)).toBeCloseTo(baseline, 0)
    expect(await list.boundingBox()).toEqual(listBounds)
  }
  const position = await composer.boundingBox()
  await trigger.click()
  await expect(page.locator('#moru-history')).not.toBeInViewport()
  expect(await composer.boundingBox()).toEqual(position)
})

test('답변이 끝나면 기록이 갱신되고 개별 삭제와 전체 삭제는 확인 후 적용된다', async ({page, isMobile}) => {
  await signIn(page)
  if (isMobile) await page.getByRole('button', {name:'대화 기록'}).click()
  const panel = page.getByRole('complementary', {name:'대화 기록'})
  await expect(panel.locator('summary')).toHaveCount(2)
  await page.getByRole('textbox', {name:'질문 입력'}).fill('복학 일정')
  await page.getByRole('button', {name:'보내기'}).click()
  if (isMobile) {
    await expect(page.locator('#moru-history')).not.toBeInViewport()
    await expect(page.getByText('학사 공지를 확인하세요.', {exact:true})).toBeInViewport({ratio:1})
    await page.getByRole('button', {name:'대화 기록'}).click()
  }
  await panel.getByText('복학 일정').click()
  await panel.getByRole('button', {name:'이 대화 삭제'}).click()
  await expect(panel.locator('summary')).toHaveCount(3)
  await panel.getByRole('button', {name:'삭제 확인'}).click()
  await expect(panel.locator('summary')).toHaveCount(2)
  await panel.getByRole('button', {name:'전체 삭제'}).click()
  await panel.getByRole('button', {name:'취소'}).click()
  await expect(panel.locator('summary')).toHaveCount(2)
  await panel.getByRole('button', {name:'전체 삭제'}).click()
  await panel.getByRole('button', {name:'2건 모두 삭제'}).click()
  await expect(panel.getByText('저장된 대화가 없어요')).toBeVisible()
  await expect(page.locator('.moru-viewport').getByText('복학 일정')).toBeVisible()
})

test('프로필에서 역방향 탭 이동 시 고정 제목이 포커스를 가리지 않는다', async ({page, isMobile}) => {
  await page.setViewportSize(isMobile ? {width:320,height:568} : {width:640,height:360})
  await signIn(page)
  await page.getByRole('button', {name:'내 프로필'}).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', {name:'로그아웃'}).focus()
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Shift+Tab')
    const focused = dialog.locator(':focus')
    await expect(focused).toBeInViewport({ratio:1})
    const header = (await dialog.locator('.moru-head').boundingBox())!
    expect((await focused.boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height)
    if (await focused.getAttribute('name') === 'cohort') break
  }
  await expect(dialog.locator('[name=cohort]')).toBeFocused()
})

test('짧은 화면에서 프로필 저장 실패를 바로 확인하고 입력값을 유지한 채 재시도한다', async ({page, isMobile}) => {
  await page.setViewportSize(isMobile ? {width:320,height:568} : {width:844,height:390})
  await signIn(page)
  await page.route('**/api/alerts', route => route.fulfill({status:503}), {times:1})
  await page.getByRole('button', {name:'내 프로필'}).click()
  const dialog = page.getByRole('dialog')
  const major = dialog.locator('[name=major]')
  await major.fill('공학부')
  const save = dialog.getByRole('button', {name:'변경 사항 저장'})
  await save.click()
  const alert = dialog.getByRole('alert')
  await expect(alert).toContainText('저장하지 못했어요')
  await expect(alert).toBeFocused()
  await expect(alert).toBeInViewport({ratio:1})
  await expect(major).toHaveValue('공학부')
  await save.click()
  await expect(dialog).toBeHidden()
})

test('검색하면 일괄 삭제 확인을 취소하고 일치한 기록만 개별 삭제할 수 있다', async ({page, isMobile}) => {
  await signIn(page)
  if (isMobile) await page.getByRole('button', {name:'대화 기록'}).click()
  const panel = page.getByRole('complementary', {name:'대화 기록'})
  const search = panel.getByRole('searchbox')
  await panel.getByRole('button', {name:'전체 삭제'}).click()
  await expect(panel.getByRole('button', {name:'2건 모두 삭제'})).toBeVisible()
  await search.fill('학생생활관')
  await expect(panel.locator('summary')).toHaveCount(1)
  await expect(panel.getByRole('button', {name:/전체 삭제|모두 삭제/})).toHaveCount(0)
  await panel.getByText('방학 중 잔류 신청').click()
  await panel.getByRole('button', {name:'이 대화 삭제'}).click()
  await panel.getByRole('button', {name:'삭제 확인'}).click()
  await expect(panel.getByText(/다른 단어로 검색해 보세요/)).toBeVisible()
  await expect(panel.getByRole('button', {name:/전체 삭제|모두 삭제/})).toHaveCount(0)
  await search.fill('')
  await expect(panel.getByText('교내 장학금')).toBeVisible()
  await expect(panel.getByRole('button', {name:'전체 삭제'})).toBeVisible()
})

test('높이가 낮은 화면에서 기록과 긴 초안을 함께 열어도 대화 본문과 전송 버튼이 남는다', async ({page, isMobile}) => {
  await page.setViewportSize(isMobile ? {width:390,height:354} : {width:844,height:390})
  await signIn(page)
  await page.getByRole('button', {name:'대화 기록'}).click()
  const history = page.getByRole('complementary', {name:'대화 기록'})
  await history.getByText('방학 중 잔류 신청').click()
  const input = page.getByRole('textbox', {name:'질문 입력'})
  await input.fill('신청 일정을 알려주세요.\n'.repeat(8))
  const viewport = (await page.locator('.moru-viewport').boundingBox())!
  const panel = (await history.boundingBox())!
  expect(viewport.height).toBeGreaterThanOrEqual(72)
  expect(panel.x + panel.width).toBeLessThanOrEqual(viewport.x)
  expect(await history.locator('.moru-history-list').evaluate(el => el.clientHeight)).toBeGreaterThanOrEqual(48)
  await expect(page.getByRole('button', {name:'보내기'})).toBeInViewport({ratio:1})
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0)
  await page.getByRole('button', {name:'대화 기록'}).click()
  await expect(input).toHaveValue('신청 일정을 알려주세요.\n'.repeat(8))
  await page.setViewportSize({width:375,height:500})
  await page.getByRole('button', {name:'대화 기록'}).click()
  await input.fill('가'.repeat(4100))
  await expect(page.getByRole('alert')).toContainText('4자 줄여 주세요')
  expect((await page.locator('.moru-viewport').boundingBox())!.height).toBeGreaterThanOrEqual(84)
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0)
})

test('저장 꺼짐 상태에서 이전 기록을 읽어도 새 질문에는 인증 정보를 보내지 않는다', async ({page,isMobile}) => {
  await signIn(page, false)
  const trigger = page.getByRole('button', {name:'대화 기록'})
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await trigger.click()
  await expect(page.getByText('방학 중 잔류 신청')).toBeVisible()
  await page.getByRole('textbox', {name:'질문 입력'}).fill('수강 신청')
  const request = page.waitForRequest('**/api/chat')
  await page.getByRole('button', {name:'보내기'}).click()
  expect((await request).headers().authorization).toBeUndefined()
  if (isMobile) {
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await trigger.click()
  }
  await page.getByRole('button', {name:'기록 저장 꺼짐'}).click()
  await expect(page.getByRole('dialog', {name:'내 프로필'})).toBeVisible()
})

test('기존 통학버스 기록에서 답변과 원문 두 건, 전화번호를 구분한다', async ({page,isMobile}) => {
  const title = '2026학년도 1학기 고양창의캠퍼스 통학버스 운영 안내'
  const url = 'https://www.joongbu.ac.kr/board.es?mid=a10504010000&bid=0023&act=view&list_no=330381'
  const answer = [
    `「${title}」에는 등교와 하교 시간표가 나뉘어 있어요. 아래 공지의 ‘등·하교 노선 시간표’에서 이용할 노선의 출발 시간과 타는 곳을 확인해 주세요.`,
    `${title} ${url}`,
    '스쿨버스 · 고양창의캠퍼스안내 · 학교소개 https://www.joongbu.ac.kr/menu.es?mid=a10107020000',
    '학생통학버스 복지시설 031-8075-1094',
  ].join('\n')
  await page.emulateMedia({colorScheme:isMobile?'light':'dark'})
  await mockAccount(page)
  await page.route('**/api/alerts/history',route=>route.fulfill({json:[{id:7,created:Date.now(),question:'통학버스',answer}]}))
  await submitLogin(page)
  if (isMobile) await page.getByRole('button',{name:'대화 기록'}).click()
  const record = page.locator('.moru-record')
  await record.locator('summary').click()
  await expect(record.getByRole('link',{name:'공지 원문 보기'})).toHaveAttribute('href',url)
  await expect(record.getByRole('link',{name:/스쿨버스/})).toBeVisible()
  await expect(record.getByRole('link',{name:/031-8075-1094/})).toHaveAttribute('href','tel:031-8075-1094')
  expect((await record.innerText()).split(title)).toHaveLength(2)
  expect(await record.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})
