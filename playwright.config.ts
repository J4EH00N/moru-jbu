import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4187'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  use: { baseURL, locale:'ko-KR', timezoneId:'America/Los_Angeles' },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4187 --strictPort --bypass-lock',
    url: baseURL,
    env: {CHAT_OFFLINE:'1', CHAT_CORPUS:'tests/fixtures/chat-corpus.json', MORU_DATABASE_URL:''},
  },
  projects: [
    {name:'mobile', use:{viewport:{width:390,height:844}, isMobile:true, hasTouch:true}},
    {name:'desktop', use:{viewport:{width:1440,height:900}}},
  ],
})
