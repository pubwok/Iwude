import 'server-only'
import type { EventState, User, UserRole } from '@/types/domain'
import { serverClient } from './server'

type Database = Awaited<ReturnType<typeof serverClient>>

export async function eventState(db: Database, actor: User, scanner = false, includeArchivedAttendance = false, memberPortal = false): Promise<EventState> {
  async function all<T>(table: string, column = 'id', scope?: [string, string]) {
    const records: T[] = []
    const size = 500
    for (let offset = 0; ; offset += size) {
      let query = db.from(table).select('*').order(column).order('id').range(offset, offset + size - 1)
      if (scope) query = query.eq(...scope)
      const { data, error } = await query
      if (error || !data) throw new Error('Unable to load event records.')
      records.push(...data as T[])
      if (data.length < size) return records
    }
  }
  const { data: event, error } = await db.from('events').select('*').order('id').limit(1).single()
  if (error || !event) throw new Error('Unable to load event information.')
  const state: EventState = {
    event: { id: event.id, name: event.name, association: event.association, date: event.event_date || 'To be announced', time: event.event_time || 'To be announced', venue: event.venue || 'To be announced', defaultAllocation: event.default_allocation, allocationLimit: event.allocation_limit },
    users: [actor], members: [], guests: [], invitations: [], checkIns: [], adjustments: [], auditLogs: [],
  }
  if (scanner) {
    const { data, error: admissionsError } = await db.rpc('recent_admissions')
    if (admissionsError) throw new Error('Unable to load recent admissions.')
    return { ...state, recentAdmissions: data ?? [] }
  }
  const owner = memberPortal ? actor.memberId : undefined
  const admin = !memberPortal && actor.role === 'administrator'
  const registration = actor.role === 'registration_officer'
  const slotsRequest = Promise.resolve(db.rpc('member_slot_counts'))
  const [members, guests, invitations, checkIns, profiles, adjustments, auditLogs] = await Promise.all([
    all<{ id: string; reference: string; title: string; first_name: string; last_name: string; phone: string; email: string | null; allocation: number; active: boolean; created_at: string; registered_by: string | null }>('members', 'created_at', owner ? ['id', owner] : ['event_id', event.id]),
    registration ? [] : all<{ id: string; member_id: string; title: string; full_name: string; phone: string | null; email: string | null; created_at: string }>('guests', 'created_at', owner ? ['member_id', owner] : undefined),
    all<{ id: string; reference: string; token: string; guest_id: string | null; member_id: string; status: EventState['invitations'][number]['status']; created_at: string }>('invitations', 'created_at', owner ? ['member_id', owner] : undefined),
    registration ? [] : all<{ id: string; invitation_id: string; checked_in_at: string; verified_by: string; reversed_at: string | null; reversed_by: string | null }>('check_ins', 'checked_in_at'),
    admin ? all<{ id: string; name: string; email: string | null; role: UserRole; member_id: string | null; active: boolean; must_change_password: boolean }>('profiles') : [],
    admin ? all<{ id: string; member_id: string | null; previous_allocation: number; new_allocation: number; reason: string; actor_id: string; created_at: string }>('allocation_adjustments', 'created_at') : [],
    admin ? all<{ id: string; actor_id: string; actor_name_snapshot: string | null; action: string; target_id: string; target_member_reference: string | null; created_at: string }>('audit_logs', 'created_at') : [],
  ])
  const slots = await slotsRequest
  if (slots.error) throw new Error('Unable to load guest allocations.')
  const counts = new Map<string, number>((slots.data ?? []).map((row: { member_id: string; consumed: number }) => [row.member_id, Number(row.consumed)]))
  const onboarding = new Map<string, EventState['members'][number]['onboardingStatus']>()
  if (registration) {
    for (let offset = 0; ; offset += 500) {
      const result = await db.rpc('member_onboarding_status', { p_event: event.id }).order('member_id').range(offset, offset + 499)
      if (result.error) throw new Error('Unable to load member access status.')
      const rows = result.data as { member_id: string; status: EventState['members'][number]['onboardingStatus'] }[]
      for (const row of rows) onboarding.set(row.member_id, row.status)
      if (rows.length < 500) break
    }
  }
  const memberIds = new Set(members.map(({ id }) => id))
  const actorName = (id: string | null) => profiles.find((profile) => profile.id === id)?.name ?? (id === actor.id ? actor.name : '—')
  state.users = admin ? profiles.map((row) => ({ id: row.id, name: row.name, email: row.email ?? '', role: row.role, memberId: row.member_id ?? undefined, active: row.active })) : [actor]
  state.members = members.map((row) => {
    const consumedSlots = counts.get(row.id) ?? 0
    const account = profiles.find((profile) => profile.member_id === row.id)
    const onboardingStatus = admin
      ? !row.active || account?.active === false ? 'Deactivated'
        : !account ? 'Access not set up' : account.must_change_password ? 'Password change required' : 'Access enabled'
      : onboarding.get(row.id)
    return { onboardingStatus, id: row.id, reference: row.reference, title: row.title, firstName: row.first_name, lastName: row.last_name, phone: row.phone, email: row.email ?? undefined, allocation: row.allocation, consumedSlots, remainingSlots: row.allocation - consumedSlots, status: row.active ? 'active' : 'inactive', accountAccess: row.active && onboardingStatus !== 'Deactivated' && onboardingStatus !== 'Access not set up' ? 'enabled' : 'disabled', registeredAt: row.created_at, registeredBy: actorName(row.registered_by), registeredById: row.registered_by ?? undefined }
  })
  state.guests = guests.filter((row) => memberIds.has(row.member_id)).map((row) => ({ id: row.id, memberId: row.member_id, title: row.title, fullName: row.full_name, phone: row.phone ?? undefined, email: row.email ?? undefined, invitedAt: row.created_at }))
  state.invitations = invitations.filter((row) => memberIds.has(row.member_id)).map((row) => ({ id: row.id, reference: row.reference, token: row.token, type: row.guest_id ? 'guest' : 'member', memberId: row.member_id, guestId: row.guest_id ?? undefined, status: row.status, issuedAt: row.created_at }))
  const invitationIds = new Set(state.invitations.map(({ id }) => id))
  state.checkIns = checkIns.filter((row) => invitationIds.has(row.invitation_id)).map((row) => ({ id: row.id, invitationId: row.invitation_id, checkedInAt: row.checked_in_at, verifiedBy: actorName(row.verified_by), reversedAt: row.reversed_at ?? undefined, reversedBy: row.reversed_by ? actorName(row.reversed_by) : undefined }))
  state.adjustments = adjustments.flatMap((row) => {
    if (!row.member_id || !memberIds.has(row.member_id)) return []
    return [{
      id: row.id, memberId: row.member_id, previousAllocation: row.previous_allocation,
      newAllocation: row.new_allocation, amount: row.new_allocation - row.previous_allocation,
      reason: row.reason, administrator: actorName(row.actor_id), createdAt: row.created_at,
    }]
  })
  state.auditLogs = auditLogs.map((row) => ({ id: row.id, actorId: row.actor_id, actorName: row.actor_name_snapshot ?? actorName(row.actor_id), action: row.action.replaceAll('_', ' '), details: row.target_member_reference ?? row.target_id, targetId: row.target_id, createdAt: row.created_at }))
  if (admin && includeArchivedAttendance) {
    const rows = await all<{
      id: string; invitation_reference: string; invitation_type: 'member' | 'guest'; invitee_name: string
      member_reference: string; verified_by: string; checked_in_at: string; reversed_at: string | null
    }>('archived_check_ins', 'checked_in_at', ['event_id', event.id])
    state.archivedCheckIns = rows.reverse().map((row) => ({
      id: row.id, reference: row.invitation_reference, type: row.invitation_type, name: row.invitee_name,
      memberReference: row.member_reference, verifier: actorName(row.verified_by), checkedInAt: row.checked_in_at,
      reversedAt: row.reversed_at ?? undefined,
    }))
  }
  return state
}
