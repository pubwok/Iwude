import { redirect } from 'next/navigation'
import { ChangePasswordPage } from '@/features/auth/change-password-page'
import { routeForRole } from '@/lib/event'
import { identity } from '@/services/supabase/auth'

export const dynamic = 'force-dynamic'

export default async function Page() {
  const { user, disabled, mustChangePassword } = await identity()
  if (!user) redirect(disabled ? '/?reason=disabled' : '/?reason=session')
  if (!mustChangePassword || user.role !== 'association_member') redirect(routeForRole(user.role))
  return <ChangePasswordPage name={user.name}/>
}
