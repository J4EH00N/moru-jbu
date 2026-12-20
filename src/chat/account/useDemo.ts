import { useCallback, useState } from 'react'
import { dateFor, type Group, type HistoryItem, type Subscription } from './alerts.ts'

type Session = {
  subscriptions: Subscription[]
  history: HistoryItem[]
  historyEnabled: boolean
}

// 로그인 세션과 별개로 현재 화면에서만 유지한다. 새로고침해도 복원하지 않는다.
export function useDemo() {
  const [session, setSession] = useState<Session>()
  const record = useCallback((question: string, answer: string) => {
    const created = Date.now()
    setSession(current => {
      if (!current?.historyEnabled) return current
      const entry = {id: (current.history[0]?.id ?? 0) + 1, question, answer, created}
      return {...current, history: [entry, ...current.history].slice(0, 30)}
    })
  }, [])

  return {
    start: () => setSession({subscriptions: [], history: [], historyEnabled: true}),
    stop: () => setSession(undefined),
    demo: session && {
      ...session, record,
      toggleHistory() {
        setSession(current => current && {...current, historyEnabled: !current.historyEnabled})
      },
      removeHistory(id: number | 'all') {
        setSession(current => current && {...current, history: id === 'all' ? [] : current.history.filter(item => item.id !== id)})
      },
      save({title, url, dates}: Pick<Subscription, 'title' | 'url' | 'dates'>, {group, watching}: {group: Group; watching: boolean}) {
        setSession(current => {
          if (!current) return
          const id = (current.subscriptions[0]?.id ?? 0) + 1
          const date = dateFor(dates, group)
          const item = {id, url, title, dates, groupName: group, watching, deadline:date ?? '', pending:date === null, latestUrl: url}
          return {...current, subscriptions: [item, ...current.subscriptions.filter(sub => sub.url !== url)]}
        })
      },
      remove(url: string) {
        setSession(current => current && {...current, subscriptions: current.subscriptions.filter(sub => sub.url !== url)})
      },
    },
  }
}
