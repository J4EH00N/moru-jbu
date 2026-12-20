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
  await expect(dialog.getByText(/중부대학교 계정/)).toBeVisible()
  await dialog.getByText('개인정보 처리방침').click()
  await expect(dialog.getByRole('link',{name:/문의/})).toHaveAttribute('href','mailto:wogns7930@jmail.ac.kr')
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

test('학교 Google 첫 로그인 후 학번과 전공을 선택하고 내 프로필에서 확인한다',async ({page,isMobile})=>{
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
  const consent = dialog.getByRole('checkbox',{name:/개인정보 수집/})
  await expect(campus).toBeFocused()
  await campus.selectOption('충청국제캠퍼스')
  await dialog.getByRole('button',{name:'저장하고 계속'}).click()
  await expect(consent).toBeFocused()
  await dialog.getByRole('button',{name:'내용 보기'}).click()
  await expect(dialog.getByRole('link',{name:/문의/})).toBeVisible()
  await expect(consent).not.toBeChecked()
  await expect(dialog).toHaveCSS('scrollbar-width','none')
  const box = (await dialog.boundingBox())!
  const x = box.x + box.width/2, y = box.y + box.height*0.72
  const top = () => dialog.evaluate(el=>el.scrollTop)
  const before = await top()
  if (isMobile) {
    const client = await page.context().newCDPSession(page)
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]})
    await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-180}]})
    await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    await client.detach()
  } else {
    await page.mouse.move(x,y)
    await page.mouse.wheel(0,150)
  }
  await expect.poll(top).toBeGreaterThan(before)
  await page.keyboard.press('End')
  await expect(dialog.getByRole('button',{name:'회원 탈퇴'})).toBeInViewport()
  await dialog.getByRole('button',{name:'접기',exact:true}).click()
  await consent.check()
  await dialog.locator('[name=cohort]').selectOption('2024')
  await dialog.locator('[name=major]').fill('정보보호학전공')
  await dialog.getByRole('button',{name:'저장하고 계속'}).click()
  await expect(dialog.getByRole('heading',{name:'내 알림',exact:true})).toBeVisible()
  await dialog.getByRole('button',{name:'닫기'}).click()
  await page.getByRole('button',{name:'내 프로필'}).click()
  // 이전 패널에서 뒤늦게 도착한 close 이벤트가 새 화면을 덮으면 안 된다.
  await dialog.dispatchEvent('close')
  await expect(consent).toHaveCount(0)
  await expect(dialog.getByRole('button',{name:'개인정보 처리방침'})).toBeVisible()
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

test('회원 탈퇴를 취소하면 요청하지 않고, 삭제를 확정하면 로그아웃한다',async({page})=>{
  await mockGoogle(page,{id:'student'})
  const user={...emptyProfile,campus:'고양창의캠퍼스',configured:true,name:'student@jmail.ac.kr'}
  await page.route('**/api/alerts',route=>route.fulfill({json:{user,alerts:[],subscriptions:[],recommendations:[]}}))
  let calls=0
  await page.route('**/api/alerts/account',route=>{
    expect(route.request().method()).toBe('DELETE')
    expect(route.request().headers()['x-moru-confirm']).toBe('delete-account')
    expect(route.request().postData()).toBeNull()
    return ++calls===1 ? route.fulfill({status:409,json:{}}) : route.fulfill({json:{deleted:true}})
  })
  await submitLogin(page)
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await button('내 프로필').click()
  await expect(button('운영 관리')).toHaveCount(0)
  await button('회원 탈퇴').click()
  await button('취소').click()
  expect(calls).toBe(0)
  await button('회원 탈퇴').click()
  await button('모루 계정 영구 삭제').click()
  await expect(page.getByRole('alert')).toContainText('로그인 상태를 확인할 수 없어요.')
  await button('모루 계정 영구 삭제').click()
  await expect(page.getByText('회원 탈퇴가 완료됐어요.')).toBeVisible()
  await expect(button('내 프로필')).toHaveCount(0)
  expect(calls).toBe(2)
})

test('운영 관리에서 갱신 실패를 확인하고 피드백을 검토한다',async({page})=>{
  await mockGoogle(page,{id:'operator'})
  const user={...emptyProfile,configured:true,campus:'고양창의캠퍼스',name:'student@jmail.ac.kr'}
  await page.route('**/api/alerts',route=>route.fulfill({json:{user,operator:true,refreshWarning:true,alerts:[],subscriptions:[],recommendations:[]}}))
  let status='new', complete=false
  await page.route('**/api/alerts/admin',route=>{
    const input=route.request().postDataJSON()
    if(input?.action==='review') status=input.status
    if(input?.action==='refresh') complete=true
    const now=new Date().toISOString()
    return route.fulfill({json:{profiles:1,questions:5,notices:626,saved:3,success:complete?now:null,
      runs:[{finished_at:now,complete,updated:0,boards:4,failures:complete?0:1}],
      summary:{pending:1,up:2,down:1},cases:status==='fixed'?[]:[{id:1,status,topic:'기숙사',reason:'schedule',note:'날짜 확인'}]}})
  })
  await submitLogin(page)
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await button('내 프로필').click()
  await button('운영 관리').click()
  await expect(page.getByRole('alert')).toContainText('오류 1건')
  await button('다시 수집').click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await button('검토 시작').click()
  await page.getByLabel('처리 근거').fill('원문 확인')
  await button('반영 완료').click()
  await expect(page.getByText('검토할 의견이 없어요.')).toBeVisible()
})
