import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { LoginPage } from '@/features/auth/login-page'
import { identity } from '@/services/supabase/auth'

export default async function Page() {
  const marker = (await cookies()).get('iwude-recovery')?.value
  if (!marker) redirect('/forgot-password?reason=expired')
  const { db, user } = await identity()
  const { data } = await db.auth.getClaims()
  if (!user || data?.claims.session_id !== marker) redirect('/forgot-password?reason=expired')
  return <LoginPage mode="reset"/>
}
