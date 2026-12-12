import Link from 'next/link'
import type { Metadata } from 'next'
import { ConfirmRecovery } from '@/features/auth/confirm-recovery'

export const metadata: Metadata = { title: 'Confirm password recovery', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function Page({ searchParams }: { searchParams: Promise<{ token_hash?: string }> }) {
  const token = (await searchParams).token_hash
  return <main className="mx-auto mt-16 max-w-md rounded-xl border border-border bg-card p-6 shadow-sm">
    <h1 className="font-serif text-3xl">Confirm password recovery</h1>
    {typeof token === 'string' && /^[a-zA-Z0-9_-]{20,256}$/.test(token)
      ? <ConfirmRecovery token={token}/>
      : <p role="alert" className="mt-4 text-sm text-destructive">This recovery link is invalid.</p>}
    <Link href="/forgot-password" className="mt-4 block text-sm text-primary">Request a new recovery email</Link>
  </main>
}
