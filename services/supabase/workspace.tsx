import 'server-only'
import type { UserRole } from '@/types/domain'
import { EventProvider } from '@/providers/event-provider'
import { requireUser } from './auth'
import { eventState } from './event-data'

export async function Workspace({ children, roles, scanner, archivedAttendance }: { children: React.ReactNode; roles: UserRole[]; scanner?: boolean; archivedAttendance?: boolean }) {
  const { db, user } = await requireUser(roles)
  const state = await eventState(db, user, scanner, archivedAttendance, roles.includes('association_member'))
  return <EventProvider state={state} currentUser={user}>{children}</EventProvider>
}
