'use client'

import { useActionState, useState } from 'react'
import { Eye, EyeOff, LockKeyhole } from 'lucide-react'
import { changeInitialPassword } from '@/services/supabase/auth-actions'
import { maximumPasswordBytes, minimumPasswordLength, passwordRequirements } from '@/lib/password-policy.mjs'
import { ThemeToggle } from '@/components/event/theme-toggle'
import { SignOutButton } from './sign-out-button'

function PasswordField({ name, label }: { name: string; label: string }) {
  const [visible, setVisible] = useState(false)
  return <div className="space-y-1">
    <label htmlFor={name} className="text-xs font-medium">{label}</label>
    <div className="relative">
      <input id={name} name={name} type={visible ? 'text' : 'password'} required minLength={minimumPasswordLength} maxLength={maximumPasswordBytes}
        autoComplete="new-password" aria-describedby="password-requirements" className="h-10 w-full rounded-md border border-input bg-background px-3 pr-10 text-sm"/>
      <button type="button" className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
        aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={visible} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={16}/> : <Eye size={16}/>}
      </button>
    </div>
  </div>
}

export function ChangePasswordPage({ name }: { name: string }) {
  const [feedback, action, pending] = useActionState(changeInitialPassword, {})
  return <main className="mx-auto min-h-screen max-w-6xl px-4 py-8">
    <header className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-3"><span className="flex size-10 items-center justify-center rounded-full border border-accent font-serif text-accent">EA</span>
        <span className="text-[10px] font-semibold uppercase tracking-wider">Egbe Ajiroba<br/>Adimula Ile Ijesa</span></div>
      <ThemeToggle/>
    </header>
    <section className="mx-auto mt-12 max-w-md rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
      <div className="mb-4 flex size-11 items-center justify-center rounded-md bg-success/10 text-success"><LockKeyhole size={19}/></div>
      <p className="text-xs font-semibold uppercase tracking-wider text-success">Iwude 2026 · Member portal</p>
      <h1 className="mt-2 font-serif text-3xl font-semibold">Welcome, {name}</h1>
      <p className="mt-2 text-sm text-muted-foreground">Choose a new password before opening your member portal.</p>
      <form action={action} className="mt-5 flex flex-col gap-4">
        <PasswordField name="password" label="New password"/>
        <PasswordField name="confirm" label="Confirm password"/>
        <p id="password-requirements" className="text-xs text-muted-foreground">{passwordRequirements} Choose a password different from your temporary password.</p>
        {feedback.error && <p role="alert" className="text-xs text-destructive">{feedback.error}</p>}
        <button disabled={pending} className="h-10 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50">{pending ? 'Changing password…' : 'Change password'}</button>
      </form>
      <div className="mt-4 flex justify-end"><SignOutButton className="rounded-md border border-border px-3 py-2 text-xs">Log out</SignOutButton></div>
    </section>
  </main>
}
