import { ShieldCheck } from 'lucide-react'
import type { RowAction } from '@/components/shared/row-actions'
import { memberName } from '@/lib/event'
import type { EventState, Member, User } from '@/types/domain'

export function memberAdminAction(state: EventState, member: Member, actor: User, pending: boolean,
  update: (operation: 'setMemberAdmin', input: { id: string; admin: boolean }) => Promise<unknown>,
): RowAction | null {
  const account = state.users.find(user => user.memberId === member.id)
  if (actor.role !== 'administrator' || !account || account.id === actor.id) return null
  const promote = account.role === 'association_member'
  return {
    label: promote ? 'Promote to administrator' : 'Remove administrator privileges',
    icon: ShieldCheck,
    disabled: pending || (promote && (!account.active || member.status !== 'active')),
    destructive: !promote,
    confirm: {
      description: promote
        ? `${memberName(member)} will receive full administrative privileges, including managing accounts, invitations and event settings. Their existing membership and login will be preserved.`
        : `${memberName(member)} will immediately lose administrator access. Their membership, invitations and guest allocations will be preserved.`,
      run: async () => { await update('setMemberAdmin', { id: member.id, admin: promote }) },
    },
  }
}
