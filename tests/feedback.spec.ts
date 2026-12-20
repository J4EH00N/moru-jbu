import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', {name, exact:true})
async function ask(page: Page, text: string) {
  await page.getByRole('textbox', {name:'질문 입력'}).fill(text)
  await button(page,'보내기').click()
}

test.beforeEach(async ({ page }) => {
  // The offline test server has no database. Simulate eligible answers, including a bad ID on a crisis reply.
  let count = 0
  await page.route('**/api/chat', async route => {
    const response = await route.fetch()
    await route.fulfill({response, json:{...await response.json(), feedbackId:'reply-' + (++count)}})
  })
})

test('비회원도 답변별로 평가를 바꾸거나 취소할 수 있다', async ({ page }) => {
  const calls: unknown[] = []
  await page.route('**/api/feedback', route => {
    calls.push(route.request().postDataJSON())
    return route.fulfill({status:204})
  })
  await page.goto('/')
  await ask(page,'기숙사')
  const up = button(page,'도움이 됐어요').first()
  const down = button(page,'도움이 안 됐어요').first()
  await up.click()
  await expect(up).toHaveAttribute('aria-pressed','true')
  await down.click()
  await expect(button(page,'의견 보내기')).toBeDisabled()
  await page.getByText('기간이나 대상이 달라요',{exact:true}).click()
  await button(page,'의견 보내기').click()
  await expect(down).toHaveAttribute('aria-pressed','true')
  await expect(up).toHaveAttribute('aria-pressed','false')
  await ask(page,'휴학')
  await expect(button(page,'도움이 안 됐어요')).toHaveCount(2)
  await expect(button(page,'도움이 안 됐어요').last()).toHaveAttribute('aria-pressed','false')
  await down.click()
  await expect(page.getByRole('radio',{name:'기간이나 대상이 달라요'})).toBeChecked()
  await page.getByText('설명이 부족해요',{exact:true}).click()
  await button(page,'수정하기').click()
  await expect(down).toHaveAttribute('aria-expanded','false')
  await down.click()
  await button(page,'평가 취소').click()
  await expect(down).toHaveAttribute('aria-pressed','false')
  expect(calls).toEqual([
    {id:'reply-1',rating:'up'},
    {id:'reply-1',rating:'down',reason:'schedule',note:''},
    {id:'reply-1',rating:'down',reason:'unclear',note:''},
    {id:'reply-1',rating:null},
  ])
})

test('학생이 선택한 한 질문만 공유하고 체크를 풀면 다시 전송하지 않는다', async ({page}) => {
  const sent:unknown[] = []
  await page.route('**/api/feedback',route=>{
    sent.push(route.request().postDataJSON())
    return route.fulfill({status:204})
  })
  await page.goto('/')
  const question='기숙사 신청 언제야?'
  await ask(page,question)
  await ask(page,'휴학')
  const down=button(page,'도움이 안 됐어요').first()
  await down.click()
  await page.getByText('기타',{exact:true}).click()
  const share=page.getByRole('checkbox',{name:'이 질문도 운영자에게 보내기 (선택)'})
  await expect(share).not.toBeChecked()
  await share.focus()
  await page.keyboard.press('Space')
  await expect(page.getByRole('blockquote')).toHaveText(question)
  expect(sent).toHaveLength(0)
  await button(page,'의견 보내기').click()
  await expect(down).toHaveAttribute('aria-pressed','true')
  await down.click()
  await expect(share).toBeChecked()
  await share.uncheck()
  await button(page,'수정하기').click()
  await expect(down).toHaveAttribute('aria-expanded','false')
  expect(sent).toEqual([
    {id:'reply-1',rating:'down',reason:'other',note:'',shareQuestion:true,question},
    {id:'reply-1',rating:'down',reason:'other',note:''},
  ])
})

test('전송에 실패해도 의견과 질문 초안을 유지하고 재시도한다', async ({page}) => {
  let attempts = 0
  await page.route('**/api/feedback', route => route.fulfill({status:++attempts === 1 ? 503 : 204}))
  await page.goto('/')
  await ask(page,'기숙사')
  const question = page.getByRole('textbox',{name:'질문 입력'})
  await question.fill('다음 질문')
  const down = button(page,'도움이 안 됐어요')
  await down.click()
  const form = page.getByRole('form',{name:'답변 피드백'})
  const note = form.getByRole('textbox')
  await note.press('Escape')
  await expect(form).toBeHidden()
  await expect(down).toBeFocused()
  await down.click()
  await form.getByText('기타',{exact:true}).click()
  await note.fill('마감 시간도 알려주세요')
  await button(page,'의견 보내기').click()
  await expect(form.getByRole('alert')).toBeVisible()
  await expect(note).toHaveValue('마감 시간도 알려주세요')
  await button(page,'의견 보내기').click()
  await expect(page.getByText('의견을 보냈어요')).toBeVisible()
  await expect(form).toBeHidden()
  await expect(question).toHaveValue('다음 질문')
  expect(attempts).toBe(2)
})

test('좋아요를 누르고 포커스를 옮겨도 답변이 깜빡이거나 높이가 바뀌지 않는다', async ({page,isMobile}) => {
  if (isMobile) await page.setViewportSize({width:320,height:645})
  await page.route('**/api/feedback', route => route.fulfill({status:204}))
  await page.goto('/')
  await ask(page,'기숙사')
  const up = button(page,'도움이 됐어요')
  await up.scrollIntoViewIfNeeded()
  const answer = page.locator('.chat-reveal')
  await answer.evaluate(async el => {
    const initial = el.getAnimations({subtree:true}).filter(a => a instanceof CSSAnimation && a.animationName === 'chat-enter')
    await Promise.all(initial.map(a => a.finished))
    el.addEventListener('animationstart', event => {
      if ((event as AnimationEvent).animationName === 'chat-enter') el.setAttribute('data-replayed','true')
    })
  })
  const viewport = page.locator('.moru-viewport')
  const height = await viewport.evaluate(el => el.scrollHeight)
  await up.focus()
  await up.press('Enter')
  await expect(up).toHaveAttribute('aria-pressed','true')
  await expect(up).toBeFocused()
  await page.getByRole('textbox',{name:'질문 입력'}).focus()
  await up.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect(page.locator('[data-replayed]')).toHaveCount(0)
  expect(await viewport.evaluate(el => el.scrollHeight)).toBe(height)
})

test('좋아요를 취소할 수 있고 만료된 답변은 전송 성공으로 표시하지 않는다', async ({page}) => {
  const ratings: unknown[] = []
  await page.route('**/api/feedback', route => {
    ratings.push(route.request().postDataJSON().rating)
    return route.fulfill({status:ratings.length === 3 ? 410 : 204})
  })
  await page.goto('/')
  await ask(page,'기숙사')
  const up = button(page,'도움이 됐어요')
  await up.click()
  await expect(up).toHaveAttribute('aria-pressed','true')
  await up.click()
  await expect(page.getByText('평가를 취소했어요')).toBeVisible()
  await up.click()
  await expect(page.getByText(/평가 시간이 지났어요/)).toBeVisible()
  await expect(up).toHaveAttribute('aria-pressed','false')
  expect(ratings).toEqual(['up',null,'up'])
})

test('위기 상담 답변은 평가할 수 없다', async ({page}) => {
  await page.goto('/')
  await ask(page,'죽고 싶어')
  await expect(button(page,'답 복사')).toBeVisible()
  await expect(button(page,'도움이 됐어요')).toHaveCount(0)
  await expect(button(page,'도움이 안 됐어요')).toHaveCount(0)
})
