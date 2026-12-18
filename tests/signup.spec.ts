import {test, expect, type Page} from '@playwright/test'

// Stay on the test server. The live delivery and session are covered by the
// separate local Auth + Mailpit integration test.
async function begin(page: Page, emailMode: 'code' | 'team-link') {
  await page.route('**/api/alerts/config', route=>route.fulfill({json:{
    url:new URL(route.request().url()).origin, key:'sb_publishable_test', emailMode, google:false,
  }}))
  await page.route('**/auth/v1/signup*', route=>route.fulfill({json:{id:'test',email:'student@example.com'}}))
  await page.goto('/')
  await page.getByRole('button',{name:'회원가입',exact:true}).click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('[name=email]').fill('student@example.com')
  await dialog.locator('[name=password]').fill('demo-password')
  await dialog.locator('[name=confirmPassword]').fill('demo-password')
  return dialog
}

test('팀 이메일 인증은 링크를 안내하고 번호 입력을 요구하지 않는다',async ({page})=>{
  const dialog = await begin(page,'team-link')
  await expect(dialog.getByText(/Supabase 팀/)).toBeVisible()
  await dialog.getByRole('button',{name:'인증 메일 받기'}).click()
  await expect(dialog.getByText(/인증 링크를 이 브라우저/)).toBeVisible()
  await expect(dialog.locator('[name=otp]')).toHaveCount(0)
  await expect(dialog.getByRole('button',{name:/인증 메일 다시 받기/})).toBeDisabled()
  await dialog.getByRole('button',{name:'이메일 변경'}).click()
  await expect(dialog.locator('[name=password]')).toHaveValue('')
})

test('6자리 입력과 재발송 대기, 잘못된 번호를 확인한다',async ({page})=>{
  await page.route('**/auth/v1/verify*', route=>route.fulfill({status:403,json:{code:403,message:'Expired',error_code:'otp_expired'}}))
  const dialog = await begin(page,'code')
  await dialog.getByRole('button',{name:'인증번호 받기'}).click()
  const otp = dialog.getByRole('textbox',{name:'인증번호'})
  await expect(otp).toBeVisible()
  await expect(dialog.getByRole('button',{name:/인증번호 다시 받기/})).toBeDisabled()
  const verify = dialog.getByRole('button',{name:'인증하고 계속'})
  await otp.fill('12')
  await expect(verify).toBeDisabled()
  await otp.fill('012 345')
  await expect(otp).toHaveValue('012345')
  await verify.click()
  await expect(dialog.getByRole('alert')).toContainText('인증번호가 틀렸거나')
  await expect(dialog.locator('[name=cohort]')).toHaveCount(0)
})
