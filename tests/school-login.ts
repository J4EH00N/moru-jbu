import type { Page } from '@playwright/test'

export async function mockGoogle(page:Page, profile:object, email='student@jmail.ac.kr') {
  const user = {...profile,email,identities:[{provider:'google',identity_data:{email,email_verified:true}}]}
  const payload = Buffer.from(JSON.stringify({amr:[{method:'oauth'}],exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')
  await page.route('**/api/alerts/config',route=>route.fulfill({json:{
    url:new URL(route.request().url()).origin,key:'sb_publishable_test',google:true,
  }}))
  await page.route('**/auth/v1/authorize*', route => route.fulfill({
    status:302,headers:{location:new URL(route.request().url()).origin+'/?code=test'},
  }))
  await page.route('**/auth/v1/token*',route=>route.fulfill({json:{
    access_token:'eyJhbGciOiJIUzI1NiJ9.'+payload+'.dGVzdA',refresh_token:'mock-refresh',expires_in:3600,token_type:'bearer',user,
  }}))
  await page.route('**/auth/v1/logout*',route=>route.fulfill({status:204}))
}

export async function submitLogin(page:Page) {
  await page.goto('/')
  await page.getByRole('button',{name:'로그인',exact:true}).click()
  const returning = page.waitForRequest('**/auth/v1/token*')
  await page.getByRole('button',{name:'학교 Google 계정으로 계속하기'}).click()
  await returning
}
