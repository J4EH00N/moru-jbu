import {emptyProfile} from '../src/chat/account/alerts.ts'
import {test, expect} from '@playwright/test'
import {mockGoogle, submitLogin} from './school-login.ts'

test('학교 Google 계정만 안내하고 인증 후 같은 사이트로 돌아온다',async ({page})=>{
  await mockGoogle(page,{id:'student'})
  await page.route('**/auth/v1/authorize*',route=>route.fulfill({body:'ok'}))
  await page.goto('/')
  const origin = new URL(page.url()).origin
  await page.getByRole('button',{name:'로그인',exact:true}).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/@jmail.ac.kr/)).toBeVisible()
  await expect(dialog.locator('input')).toHaveCount(0)
  await expect(page.getByText(/회원가입|Apple로/)).toHaveCount(0)
  const request = page.waitForRequest('**/auth/v1/authorize*')
  await dialog.getByRole('button',{name:'학교 Google 계정으로 계속하기'}).click()
  const params = new URL((await request).url()).searchParams
  expect(params.get('provider')).toBe('google')
  expect(params.get('hd')).toBe('jmail.ac.kr')
  expect(params.get('redirect_to')).toBe(origin)
  expect(params.get('code_challenge')).toBeTruthy()
})

test('외부 계정은 프로필을 요청하지 않고 다시 로그인을 안내한다',async ({page})=>{
  let requests=0
  await mockGoogle(page,{id:'outside'},'outside@example.com')
  await page.route('**/api/alerts',route=>{requests++;return route.abort()})
  await submitLogin(page)
  await expect(page.getByRole('alert')).toContainText('중부대학교 Google 계정')
  await expect(page.getByRole('button',{name:'내 프로필'})).toHaveCount(0)
  expect(requests).toBe(0)
})

test('학교 Google 첫 로그인 후 학번과 전공을 선택하고 내 프로필에서 확인한다',async ({page})=>{
  await mockGoogle(page,{id:'new-student'})
  let user = {...emptyProfile,configured:false,name:'student@jmail.ac.kr'}
  await page.route('**/api/alerts',route=>{
    if(route.request().method()==='POST') user={...user,...route.request().postDataJSON(),configured:true}
    return route.fulfill({json:{user,alerts:[],subscriptions:[],recommendations:[]}})
  })
  await submitLogin(page)
  const dialog=page.getByRole('dialog')
  await expect(dialog.getByRole('heading',{name:'내 학교 정보'})).toBeVisible()
  const campus = dialog.locator('[name=campus]')
  await dialog.getByRole('button',{name:'저장하고 계속'}).click()
  await expect(campus).toBeFocused()
  await campus.selectOption('충청국제캠퍼스')
  await dialog.locator('[name=cohort]').selectOption('2024')
  await dialog.locator('[name=major]').fill('정보보호학전공')
  await dialog.getByRole('button',{name:'저장하고 계속'}).click()
  await expect(dialog.getByRole('heading',{name:'내 알림',exact:true})).toBeVisible()
  await dialog.getByRole('button',{name:'닫기'}).click()
  await page.getByRole('button',{name:'내 프로필'}).click()
  // 이전 패널에서 뒤늦게 도착한 close 이벤트가 새 화면을 덮으면 안 된다.
  await dialog.dispatchEvent('close')
  await expect(campus).toHaveValue('충청국제캠퍼스')
  await expect(dialog.locator('[name=cohort]')).toHaveValue('2024')
  await expect(dialog.locator('[name=major]')).toHaveValue('정보보호학전공')
  await dialog.getByRole('button',{name:'닫기'}).click()
  await expect(dialog).toBeHidden()
  const request = page.waitForRequest('**/api/chat')
  await page.getByRole('button',{name:'기숙사',exact:true}).click()
  expect((await request).postDataJSON().campus).toBe('충청국제캠퍼스')
  await expect(page.getByRole('link',{name:'전화 걸기'}).first()).toHaveAttribute('href','tel:041-750-6461')
})

test('로그인 없이 이용하면 작성 중인 질문을 유지하고 인증 요청을 보내지 않는다',async ({page})=>{
  await mockGoogle(page,{id:'guest'})
  const requests:string[]=[]
  page.on('request',r=>{if(r.url().includes('/auth/v1/'))requests.push(r.url())})
  await page.goto('/')
  const composer=page.getByRole('textbox',{name:'질문 입력'})
  await composer.fill('장학금 신청 기간')
  await page.getByRole('button',{name:'로그인',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'모루 시작하기'})
  await dialog.getByRole('button',{name:'로그인 없이 이용하기'}).click()
  await expect(dialog).toBeHidden()
  await expect(composer).toHaveValue('장학금 신청 기간')
  expect(requests).toEqual([])
})
