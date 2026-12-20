import { expect, test, type Page } from '@playwright/test'
import { mockGoogle } from './school-login.ts'

async function openDemo(page: Page) {
  const accountRequests: string[] = []
  await mockGoogle(page, {id:'student'})
  page.on('request', req => {
    const path = new URL(req.url()).pathname
    if (path === '/api/chat') {
      if (req.headers().authorization || req.postDataJSON().demo !== true) accountRequests.push(path)
    } else if (path !== '/api/alerts/config' && /^\/(api\/(alerts|feedback)|auth\/)/.test(path)) {
      accountRequests.push(path)
    }
  })
  await page.goto('/')
  await page.getByRole('button',{name:'로그인',exact:true}).click()
  await page.getByRole('button',{name:'심사용으로 체험하기'}).click()
  await expect(page.getByRole('button',{name:'체험 종료'})).toBeVisible()
  return accountRequests
}

test('심사위원이 실제 공지를 저장하고 알림 예시와 대화 기록을 확인한 뒤 체험을 끝낸다',async ({page, isMobile}) => {
  const requests = await openDemo(page)
  const dialog = page.getByRole('dialog')
  const button = (name:string) => page.getByRole('button',{name,exact:true})
  await button('기숙사').click()
  await button('변경되면 알려줘').first().click()
  await dialog.getByRole('combobox').selectOption('편입생')
  await dialog.locator('input[type=date]').fill('2027-02-03')
  await button('저장하고 알림 미리보기').click()
  await expect(dialog.getByRole('heading',{name:'알림 예시'})).toBeVisible()
  const item = dialog.getByRole('button',{name:/알림 켜짐 · 편입생/})
  await expect(item).toContainText('2027-02-03')
  await button('닫기').click()
  await expect(button('알림 받는 중')).toHaveCount(1)
  await button('내 알림').click()
  await item.click()
  await dialog.getByRole('checkbox').uncheck()
  await button('알림 없이 저장').click()
  await expect(dialog.getByRole('heading',{name:'알림 예시'})).toHaveCount(0)
  await dialog.getByRole('button',{name:/알림 꺼짐/}).click()
  await button('저장한 공지 삭제').click()
  await button('공지와 관련 알림 함께 삭제').click()
  await expect(dialog.getByText(/저장한 공지가 없어요/)).toBeVisible()
  await button('닫기').click()
  if (isMobile) await button('대화 기록').click()
  const history = page.getByRole('complementary',{name:'대화 기록'})
  await history.locator('summary').click()
  await expect(history.locator('.moru-record-body')).toContainText('2027')
  await button('이 대화 삭제').click()
  await button('삭제 확인').click()
  await expect(history.getByText('저장된 대화가 없어요')).toBeVisible()
  if (isMobile) await button('대화 기록').click()
  await button('체험 종료').click()
  await expect(button('로그인')).toBeVisible()
  await expect(button('대화 기록')).toHaveCount(0)
  await expect(button('기숙사')).toBeVisible()
  expect(requests).toEqual([])
})

test('비회원이 고른 공지에서 바로 체험을 시작하고 새로고침하면 저장 내용이 사라진다',async ({page}) => {
  await mockGoogle(page,{id:'student'})
  await page.goto('/')
  await page.getByRole('button',{name:'기숙사',exact:true}).click()
  await page.getByRole('button',{name:'변경되면 알려줘'}).first().click()
  const dialog = page.getByRole('dialog')
  const title = await dialog.locator('.moru-selected').innerText()
  await dialog.getByRole('button',{name:'심사용으로 체험하기'}).click()
  await expect(dialog.locator('.moru-selected')).toHaveText(title)
  await dialog.getByRole('button',{name:'저장하고 알림 미리보기'}).click()
  await expect(dialog.getByRole('button',{name:/알림 켜짐/})).toContainText(title)
  await page.reload()
  await page.getByRole('button',{name:'로그인',exact:true}).click()
  await dialog.getByRole('button',{name:'심사용으로 체험하기'}).click()
  await page.getByRole('button',{name:'내 알림'}).click()
  await expect(dialog.getByText(/저장한 공지가 없어요/)).toBeVisible()
})

test('로그인 서비스가 중단돼도 체험할 수 있고, 기록을 끈 질문과 긴급 상담은 저장하지 않는다', async ({page}) => {
  await page.route('**/api/alerts/config', route => route.fulfill({status:503}))
  await page.goto('/')
  const button = (name:string) => page.getByRole('button',{name,exact:true})
  await button('심사용 체험').click()
  await button('심사용으로 체험하기').click()
  const history = page.getByRole('complementary',{name:'대화 기록'})
  const openHistory = async () => {
    if (!await history.isVisible()) await button('대화 기록').click()
  }
  const ask = async (text:string) => {
    if (await history.isVisible()) await button('대화 기록').click()
    await page.getByRole('textbox',{name:'질문 입력'}).fill(text)
    await button('보내기').click()
    await expect(page.locator('main time')).toHaveCount(++answers)
    await openHistory()
  }
  let answers = 0
  await openHistory()
  await button('기록 저장 켜짐').click()
  await ask('기숙사')
  await expect(history.locator('summary')).toHaveCount(0)
  await button('기록 저장 꺼짐').click()
  await ask('죽고 싶어')
  await expect(history.locator('summary')).toHaveCount(0)
  await ask('기숙사 신청')
  await expect(history.locator('summary')).toHaveCount(1)
})
