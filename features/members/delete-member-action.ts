import { Trash2 } from 'lucide-react'
import type { RowAction } from '@/components/shared/row-actions'
import { memberName } from '@/lib/event'
import type { EventState, Member } from '@/types/domain'

export function deleteMemberAction(
  state: EventState, member: Member, pending: boolean, run: () => Promise<void>,
): RowAction {
  const guests = state.guests.filter((guest) => guest.memberId === member.id).length
  const invitations = new Set(state.invitations.filter((invitation) => invitation.memberId === member.id).map(({ id }) => id))
  const attendance = state.checkIns.filter((record) => invitations.has(record.invitationId)).length
  const count = (value: number, singular: string) => `${value} ${singular}${value === 1 ? '' : 's'}`
  return {
    label: 'Delete member',
    icon: Trash2,
    disabled: pending,
    confirm: {
      description: `Permanently delete ${memberName(member)} (${member.reference}) and their account. This removes ${count(guests, 'guest')} and invalidates ${count(invitations.size, 'invitation')}. ${count(attendance, 'attendance record')} will be preserved in history.`,
      run,
    },
  }
}
