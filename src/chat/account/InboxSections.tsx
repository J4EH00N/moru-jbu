import type { ReactNode } from 'react'
import { Tabs } from 'radix-ui'
import { Bell, Bookmark, Search } from 'lucide-react'

const labels = {news:'새 소식', recommendations:'맞춤 공지', saved:'저장한 공지'}
export type InboxTab = keyof typeof labels
const keys = Object.keys(labels) as InboxTab[]
const empty = {
  news: {Icon:Bell, title:'아직 새 소식이 없어요'},
  recommendations: {Icon:Search, title:'지금은 추천할 공지가 없어요'},
  saved: {Icon:Bookmark, title:'저장한 공지가 없어요'},
}

export function InboxEmpty({mobile, tab, children}: {mobile:boolean; tab:InboxTab; children:ReactNode}) {
  const {Icon, title} = empty[tab]
  const description = <p className="moru-muted">{children}</p>
  if (!mobile) return <p className="moru-muted">{title}. {children}</p>
  return <div className="moru-inbox-empty">
    <Icon size={26} strokeWidth={1.7} aria-hidden />
    <strong>{title}</strong>
    {description}
  </div>
}

type Props = Record<InboxTab, ReactNode> & {
  mobile: boolean
  tip: string
  tab: InboxTab
  change: (value: InboxTab) => void
}

export function InboxSections({mobile, tab, tip, change, ...sections}: Props) {
  if (!mobile) return <>{sections.news}{sections.recommendations}{sections.saved}</>
  return <Tabs.Root value={tab} onValueChange={value => change(value as InboxTab)} className="moru-inbox">
    <Tabs.List className="moru-tabs" aria-label="알림 분류" data-tab={tab}>
      {keys.map(key => <Tabs.Trigger key={key} value={key}>{labels[key]}</Tabs.Trigger>)}
    </Tabs.List>
    {keys.map(key => <Tabs.Content key={key} value={key} className="moru-inbox-page">
      {tip && <p className="moru-tip" role="status">{tip}</p>}
      {sections[key]}
    </Tabs.Content>)}
  </Tabs.Root>
}
