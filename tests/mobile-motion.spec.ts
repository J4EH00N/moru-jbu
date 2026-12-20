import { mockGoogle, submitLogin } from './school-login.ts'
import { test, expect, type Page } from '@playwright/test'

const button = (page:Page, name:string) => page.getByRole('button',{name, exact:true})

async function mockAccount(page:Page) {
  const user = {id:'student',email:'student@jmail.ac.kr',configured:true,historyEnabled:false,
    campus:'고양창의캠퍼스',grade:'3',major:'정보보호학전공',cohort:2024,group:'재학생',interests:['기숙사']}
  const recommendations = ['생활관 관생 모집','방학 중 잔류 신청','생활관 추가 모집','기숙사비 환불 규정'].map((title,i) =>
    ({title,url:'https://www.joongbu.ac.kr/notice/'+i,date:'2026-12-17',reasons:['기숙사']}))
  const subscriptions = [{...recommendations[1],id:1,watching:false,groupName:user.group}]
  await mockGoogle(page,user)
  await page.route('**/api/alerts',route => {
    if (route.request().method()==='POST') {
      const body = route.request().postDataJSON()
      if (body.action==='save') subscriptions.push({...recommendations[0],id:2,watching:body.watching,groupName:user.group})
    }
    return route.fulfill({json:{user,alerts:[],recommendations,subscriptions}})
  })
}

async function inbox(page:Page) {
  await submitLogin(page)
  const dialog = page.getByRole('dialog')
  await expect(button(page,'내 알림')).toBeVisible()
  await expect(dialog).toBeHidden()
  await button(page,'내 알림').click()
  return dialog
}

test.beforeEach(async ({page}) => { await mockAccount(page) })

test('알림의 공지를 펼치고 저장하면 모바일에서 저장한 항목을 바로 보여 준다', async ({page,isMobile}) => {
  const dialog = await inbox(page)
  const tabs = dialog.getByRole('tablist')
  if (isMobile) {
    await expect(dialog.getByRole('tab',{name:'새 소식'})).toHaveAttribute('aria-selected','true')
    await dialog.getByRole('tab',{name:'맞춤 공지'}).tap()
  } else {
    await expect(tabs).toHaveCount(0)
    await expect(dialog.getByRole('heading',{name:'새 소식'})).toBeVisible()
    await expect(dialog.getByRole('heading',{name:'저장한 공지와 마감일'})).toBeVisible()
  }
  const extra = dialog.getByText('생활관 추가 모집')
  await expect(extra).toBeHidden()
  await button(page,'맞춤 공지 2건 더 보기').click()
  if (isMobile) await expect(extra).toBeInViewport()
  else await expect(extra).toBeVisible()
  await button(page,'추천 접기').click()
  await expect(extra).toBeHidden()
  await button(page,'알림 설정').first().click()
  let finish!: () => void
  const pending = new Promise<void>(resolve => { finish = resolve })
  await page.route('**/api/alerts', async route => {
    if (route.request().method() === 'POST') await pending
    await route.fallback()
  })
  await expect(dialog.getByRole('combobox',{name:'나의 재학 상태 (선택)'})).toBeVisible()
  const watch=dialog.getByRole('checkbox',{name:'공지 변경과 관련 소식 받기'})
  await watch.uncheck()
  await expect(button(page,'알림 없이 저장')).toBeVisible()
  await watch.check()
  const save = button(page,'저장하고 알림 받기')
  const width = (await save.boundingBox())!.width
  await save.click()
  try {
    await expect(save).toHaveAttribute('aria-busy','true')
    await expect(save).toBeDisabled()
    expect((await save.boundingBox())!.width).toBe(width)
    await expect(dialog.locator('[data-saved]')).toHaveCount(0)
  } finally { finish() }
  await expect(dialog.getByRole('status')).toContainText('변경 소식')
  await expect(dialog.locator('[data-saved] .moru-done')).toBeVisible()
  if (isMobile) {
    await expect(dialog.getByRole('tab',{name:'저장한 공지'})).toHaveAttribute('aria-selected','true')
    await expect(dialog.getByRole('tabpanel').getByRole('button').first()).toContainText('생활관 관생 모집')
    const position = await tabs.boundingBox()
    await dialog.getByRole('tab',{name:'새 소식'}).tap()
    expect(await tabs.boundingBox()).toEqual(position)
  }
})

test('모바일 패널만 끌어 닫을 수 있고 짧게 끌면 로그인 창을 유지한다', async ({page,isMobile}) => {
  await page.goto('/')
  await button(page,'로그인').click()
  const dialog = page.getByRole('dialog')
  const google = button(page,'학교 Google 계정으로 계속하기')
  const header = dialog.locator('.moru-head')
  if (!isMobile) {
    await header.dragTo(google)
    await expect(google).toBeVisible()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    return
  }
  await header.tap({trial:true})
  const box = (await header.boundingBox())!
  const x = box.x + box.width / 2, y = box.y + 12
  const client = await page.context().newCDPSession(page)
  const touch = (type:'touchStart'|'touchMove'|'touchEnd', distance?:number) => client.send('Input.dispatchTouchEvent',{
    type, touchPoints:distance == null ? [] : [{x,y:y+distance}],
  })
  await touch('touchStart',0)
  await touch('touchMove',22)
  await expect.poll(async () => (await header.boundingBox())!.y).toBeGreaterThan(box.y+10)
  await touch('touchEnd')
  await expect(dialog).not.toHaveAttribute('data-moving','')
  await expect(google).toBeVisible()
  await touch('touchStart',0)
  await touch('touchMove',144)
  await touch('touchEnd')
  await expect(dialog).toBeHidden()
  await button(page,'로그인').tap()
  await expect(dialog).toBeVisible()
  await expect(google).toBeVisible()
  await dialog.getByRole('button',{name:'닫기'}).tap()
  await expect(dialog).toBeHidden()
})

test('동작 줄이기에서는 탭 이동과 메뉴 열기에 변형 효과를 쓰지 않는다', async ({page,isMobile}) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  const dialog = await inbox(page)
  if (isMobile) {
    await dialog.getByRole('tab',{name:'맞춤 공지'}).tap()
    await expect(dialog.getByRole('tabpanel')).toContainText('생활관 관생 모집')
  }
  expect(await dialog.evaluate(el => el.getAnimations({subtree:true}).length)).toBe(0)
  await page.keyboard.press('Escape')
  await button(page,'테마 설정').click()
  await expect(page.getByRole('menu')).toHaveCSS('transform','none')
  await expect(page.getByRole('menu')).toHaveCSS('transition-duration','0s')
})
