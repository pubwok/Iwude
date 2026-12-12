'use client'

import { useSyncExternalStore } from 'react'
import { cn } from '@/lib/utils'
import { useTheme } from 'next-themes'
import { Monitor, Moon, Sun } from 'lucide-react'

type ThemeToggleProps = { compact?: boolean; className?: string }

const subscribe = () => () => {}
const getClientSnapshot = () => true
const getServerSnapshot = () => false

export function ThemeToggle({ compact = false, className }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme()
  const mounted = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot)

  const current = mounted ? theme ?? 'system' : 'system'
  const Icon = current === 'dark' ? Moon : current === 'light' ? Sun : Monitor
  const nextTheme = current === 'light' ? 'dark' : current === 'dark' ? 'system' : 'light'
  const label = `Theme: ${current}. Switch to ${nextTheme}`

  return (
    <button
      type="button"
      onClick={() => setTheme(nextTheme)}
      aria-label={label}
      title={label}
      className={cn("inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-[10px] text-current opacity-75 transition hover:bg-current/10 hover:opacity-100", className)}
    >
      <Icon size={14} aria-hidden="true" />
      {!compact && <span className="capitalize">{current} theme</span>}
    </button>
  )
}
