import 'server-only'
import { redirect } from 'next/navigation'
import type { User, UserRole } from '@/types/domain'
import { routeForRole } from '@/lib/event'
import { serverClient } from './server'

export async function identity(writable = false) {
  const db = await serverClient(writable)
  const { data, error } = await db.auth.getUser()
  if (error && error.status && error.status >= 500) throw new Error('Authentication is temporarily unavailable.')
  if (!data.user) return { db, user: null, disabled: false }
  const { data: profile, error: profileError } = await db.from('profiles')
    .select('id,name,role,member_id,credential_version').eq('id', data.user.id).maybeSingle()
  if (profileError) throw new Error('Unable to load account access.')
  const { data: access, error: accessError } = await db.rpc('portal_access_state')
  if (accessError) throw new Error('Unable to verify account access.')
  if (!profile || !access || access === 'session_expired') return { db, user: null, disabled: access !== 'session_expired' }
  const user: User = { id: profile.id, name: profile.name, email: data.user.email ?? '', role: profile.role, memberId: profile.member_id ?? undefined, active: true }
  return { db, user, disabled: false, mustChangePassword: access === 'password_change_required', credentialVersion: profile.credential_version as string | null }
}

export async function requireUser(roles: UserRole[], writable = false) {
  const session = await identity(writable)
  if (!session.user) redirect(session.disabled ? '/?reason=disabled' : '/?reason=session')
  if (session.mustChangePassword) redirect('/change-password')
  const linkedAdmin = roles.includes('association_member') && session.user.role === 'administrator' && session.user.memberId
  if (!linkedAdmin && !roles.includes(session.user.role)) redirect(routeForRole(session.user.role))
  return { db: session.db, user: session.user }
}
