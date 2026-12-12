import { redirect } from 'next/navigation'

export default async function Page({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams
  redirect(reason && ['disabled', 'session', 'reset', 'expired'].includes(reason) ? `/?reason=${reason}` : '/')
}
