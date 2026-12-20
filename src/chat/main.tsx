import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './chat.css'

const admin = location.pathname === '/admin' || location.pathname === '/admin/'
const Page = admin
  ? lazy(() => import('./account/Operations.tsx'))
  : lazy(() => import('./App.tsx').then(({App}) => ({default: App})))

if (admin) document.title = '운영 관리 | 모루'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={admin && <p className="p-6 text-center text-sm" role="status">운영 관리 불러오는 중…</p>}>
      <Page />
    </Suspense>
  </StrictMode>
)
