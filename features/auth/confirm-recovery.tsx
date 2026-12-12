'use client'

import { useActionState } from 'react'
import { confirmRecovery } from '@/services/supabase/auth-actions'

export function ConfirmRecovery({ token }: { token: string }) {
  const [feedback, action, pending] = useActionState(confirmRecovery, {})
  return <form action={action} className="mt-5 flex flex-col gap-3">
    <input type="hidden" name="token_hash" value={token}/>
    <button disabled={pending} className="h-10 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:opacity-50">{pending ? 'Confirming…' : 'Continue to reset password'}</button>
    {feedback.error && <p role="alert" className="text-xs text-destructive">{feedback.error}</p>}
  </form>
}
