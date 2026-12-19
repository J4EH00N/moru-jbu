import { useEffect, useLayoutEffect, useState } from 'react'
import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'

const key = 'moru-theme'
const options = [
  { value: 'light', label: '라이트', Icon: Sun },
  { value: 'dark', label: '다크', Icon: Moon },
  { value: 'system', label: '시스템 설정', Icon: Monitor },
] as const

function preference(value: string | null) {
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function ThemeMenu() {
  const [mode, setMode] = useState(() => preference(document.documentElement.dataset.theme ?? null))

  useLayoutEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = mode === 'dark' || (mode === 'system' && system.matches)
      document.documentElement.dataset.theme = mode
      document.documentElement.classList.toggle('dark', dark)
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#171717' : '#ffffff')
    }
    apply()
    if (mode !== 'system') return
    system.addEventListener('change', apply)
    return () => system.removeEventListener('change', apply)
  }, [mode])

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setMode(preference(event.newValue))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  function choose(value: string) {
    const next = preference(value)
    setMode(next)
    try { localStorage.setItem(key, next) } catch { /* 저장이 차단돼도 현재 탭에는 적용한다. */ }
  }

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger className="moru-theme-trigger" aria-label="테마 설정" title="테마 설정">
        <Sun size={18} className="dark:hidden" aria-hidden="true" />
        <Moon size={18} className="hidden dark:block" aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="moru-themes" align="end" sideOffset={7} collisionPadding={10} aria-label="테마 설정">
          <DropdownMenu.RadioGroup value={mode} onValueChange={choose}>
            {options.map(({value, label, Icon}) => (
              <DropdownMenu.RadioItem key={value} value={value}>
                <Icon size={17} aria-hidden="true" />
                {label}
                <DropdownMenu.ItemIndicator><Check size={16} aria-hidden="true" /></DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
