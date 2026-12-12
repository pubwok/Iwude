import { redirect } from 'next/navigation'
import { LoginPage } from '@/features/auth/login-page'
import { routeForRole } from '@/lib/event'
import { identity } from '@/services/supabase/auth'

export default async function Page({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams
  const session = await identity().catch(() => null)
  if (session?.user) redirect(session.mustChangePassword ? '/change-password' : routeForRole(session.user.role))
  return <LoginPage mode="login" reason={session?.disabled ? 'disabled' : reason}/>
}
