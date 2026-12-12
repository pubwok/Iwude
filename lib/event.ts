import { titledName } from './titles.mjs'
import type { EventState, UserRole } from '@/types/domain'

export const invitationName = (state: EventState, invitationId: string) => {
  const invitation = state.invitations.find((item) => item.id === invitationId)
  if (!invitation) return 'Unknown'
  if (invitation.type === 'member') {
    const member = state.members.find((item) => item.id === invitation.memberId)
    return member ? memberName(member) : 'Unknown member'
  }
  const guest = state.guests.find((item) => item.id === invitation.guestId)
  return guest ? guestName(guest) : 'Unknown guest'
}
export const guestName = (guest: EventState['guests'][number]) => titledName(guest.title, guest.fullName)
export const memberName = (member: EventState['members'][number]) => titledName(member.title, [member.firstName, member.lastName].join(' '))
export const activeCheckIns = (state: EventState) => state.checkIns.filter((checkIn) => !checkIn.reversedAt)
export const routeForRole = (role: UserRole) => role === 'administrator' ? '/dashboard' : role === 'registration_officer' ? '/dashboard/members' : role === 'association_member' ? '/member' : '/check-in'
export type StaffRole = Exclude<UserRole, 'association_member'>

export function rolesForPrivatePath(pathname: string): UserRole[] | null {
  if (pathname === '/check-in') return ['administrator', 'verification_officer']
  if (pathname === '/member' || pathname.startsWith('/member/')) return ['association_member']
  if (pathname === '/dashboard/members' || pathname.startsWith('/dashboard/members/')) return ['administrator', 'registration_officer']
  if (pathname === '/dashboard' || pathname.startsWith('/dashboard/')) return ['administrator']
  return null
}
