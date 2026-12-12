'use client'

import Link from 'next/link'
import { useActionState, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { maximumPasswordBytes, minimumPasswordLength, passwordRequirements } from '@/lib/password-policy.mjs'
import { ThemeToggle } from '@/components/event/theme-toggle'
import { forgotPassword, login, resetPassword } from '@/services/supabase/auth-actions'

export function LoginPage({ mode = 'login', reason }: { mode?: 'login' | 'forgot' | 'reset'; reason?: string }) {
  const [feedback, action, pending] = useActionState(mode === 'login' ? login : mode === 'forgot' ? forgotPassword : resetPassword, {})
  const [visible, setVisible] = useState(false)
  const heading = mode === 'login' ? 'Welcome back' : mode === 'forgot' ? 'Recover your account' : 'Reset password'
  const error = feedback.error ?? (reason === 'disabled' ? 'This account has no active portal access.' : reason === 'session' ? 'Sign in to access the private portal.' : reason === 'expired' ? 'That recovery link expired. Request a fresh link.' : '')
  const inputClass = 'min-h-11 w-full rounded-md border border-input bg-background px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-ring'
  return <main className="min-h-dvh bg-background px-4 py-6 text-foreground sm:py-8">
    <header className="mx-auto flex max-w-6xl items-center justify-end">
      <ThemeToggle/>
    </header>
    <section className="mx-auto mt-4 max-w-md rounded-xl border border-border bg-card p-6 shadow-sm sm:mt-10 sm:p-8">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full border border-accent font-serif text-base">EA</span>
        <div>
          <p className="text-xs font-semibold leading-relaxed">Egbe Ajiroba Adimula Ile Ijesa</p>
          <p className="font-serif text-lg text-success">Iwude 2026</p>
        </div>
      </div>
      <h1 className="mt-6 font-serif text-4xl">{heading}</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{mode === 'login' ? 'Sign in to the Iwude 2026 portal.' : mode === 'forgot' ? 'Enter the email address associated with your account.' : passwordRequirements}</p>
      <form action={action} className="mt-5 flex flex-col gap-4">
        {mode !== 'reset' && <label className="flex flex-col gap-1.5 text-sm">Email address
          <input required name="email" type="email" autoComplete={mode === 'login' ? 'username' : 'email'} className={inputClass}/>
        </label>}
        {mode !== 'forgot' && <div>
          <label htmlFor="portal-password" className="text-sm">{mode === 'reset' ? 'New password' : 'Password'}</label>
          <div className="relative mt-1.5">
            <input id="portal-password" required name="password" type={visible ? 'text' : 'password'} autoComplete={mode === 'reset' ? 'new-password' : 'current-password'} minLength={mode === 'reset' ? minimumPasswordLength : undefined} maxLength={mode === 'reset' ? maximumPasswordBytes : undefined} className={`${inputClass} pr-12`}/>
            <button type="button" aria-label={visible ? 'Hide password' : 'Show password'} aria-controls="portal-password" onClick={() => setVisible(!visible)} className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
              {visible ? <EyeOff aria-hidden="true" size={18}/> : <Eye aria-hidden="true" size={18}/>}
            </button>
          </div>
        </div>}
        {mode === 'reset' && <label className="flex flex-col gap-1.5 text-sm">Confirm password
          <input required name="confirm" type="password" autoComplete="new-password" minLength={minimumPasswordLength} maxLength={maximumPasswordBytes} className={inputClass}/>
        </label>}
        <button disabled={pending} className="min-h-11 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50">{pending ? mode === 'login' ? 'Signing in…' : 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'reset' ? 'Set password' : 'Send recovery link'}</button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {(feedback.success || (!error && reason === 'reset')) && <p role="status" className="text-sm text-success">{feedback.success ?? 'Password updated. Sign in with your new password.'}</p>}
      </form>
      <div className="mt-4 text-sm">
        <Link href={mode === 'login' ? '/forgot-password' : '/'} className="inline-flex min-h-11 items-center rounded-sm text-success underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">{mode === 'login' ? 'Forgot password?' : 'Back to sign in'}</Link>
      </div>
    </section>
  </main>
}
