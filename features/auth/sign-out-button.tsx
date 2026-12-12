'use client'

import { useActionState } from 'react'
import { logout } from '@/services/supabase/auth-actions'

export function SignOutButton({ children, className }: { children: React.ReactNode; className: string }) {
  const [feedback, action, pending] = useActionState(logout, {})
  return <form action={action} className="contents">
    <button type="submit" disabled={pending} aria-label="Sign out" className={className}>{pending ? 'Signing out…' : children}</button>
    {feedback.error && <p role="alert" className="rounded bg-background p-1 text-xs text-destructive">{feedback.error}</p>}
  </form>
}
