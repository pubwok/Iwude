'use server'

import { randomBytes, randomUUID } from 'node:crypto'
import { titleSchema as title } from '@/lib/titles.mjs'
import { z } from 'zod'
import { passwordPolicyError } from '@/lib/password-policy.mjs'
import { unstable_noStore as noStore } from 'next/cache'
import type { MemberAccessDetails } from '@/types/domain'
import { portalLoginUrl } from '@/lib/portal-url'
import { issueTemporaryCredential, readMemberAccessCard, temporaryPolicyMessage, temporaryPolicyRejected } from './member-credentials'
import { verificationCode } from '@/lib/invitation-code.mjs'
import { identity } from './auth'
import { adminClient } from './admin'
import { anonymousClient } from './server'

const id = z.uuid()
const email = z.string().trim().toLowerCase().email().max(254)
const optionalEmail = z.union([email, z.literal('')]).optional()

const member = z.object({
  reference: z.string().trim().max(24), title,
  firstName: z.string().trim().min(2).max(60), lastName: z.string().trim().min(2).max(60),
  phone: z.string().trim().min(7).max(24), email: optionalEmail,
})
const staffRole = z.enum(['administrator','registration_officer','verification_officer'])
const schemas = {
  createMember: member.extend({ email, event: id }),
  editMember: member.extend({ id }),
  issueGuest: z.object({ id, fullName: z.string().trim().min(1).max(120), title: title.optional(), phone: z.string().trim().max(24).optional(), email: optionalEmail }),
  adjustAllocation: z.object({ id, amount: z.number().int().min(-2147483647).max(2147483647).refine((n) => n !== 0), reason: z.string().trim().min(1).max(500) }),
  cancelInvitation: z.object({ id }),
  reverseCheckIn: z.object({ id }),
  confirmCheckIn: z.object({ id }),
  provisionMemberAccess: z.object({ id }),
  resetMemberCredentials: z.object({ id }),
  shareMemberAccessCard: z.object({ id }),
  createStaff: z.object({ name: z.string().trim().min(2).max(80), email, role: staffRole }),
  setMemberAdmin: z.object({ id, admin: z.boolean() }),
  deleteMember: z.object({ id }),
  setAccess: z.object({ id, member: z.boolean(), active: z.boolean() }),
  setRole: z.object({ id, role: staffRole }),
  resetAccess: z.object({ id, member: z.boolean() }),
  updateEvent: z.object({ id, name: z.string().trim().min(1).max(120), association: z.string().trim().min(1).max(160), date: z.string().max(120), time: z.string().max(120), venue: z.string().max(160), defaultAllocation: z.coerce.number().int().min(0).max(2147483647), allocationLimit: z.coerce.number().int().min(0).max(2147483647) }),
}
export type Operation = keyof typeof schemas
export type MemberAccessOperation = 'createMember' | 'provisionMemberAccess' | 'resetMemberCredentials' | 'shareMemberAccessCard' 

function friendlyDatabaseError(error: { code?: string; message?: string }) {
  if (error.code === '42501') return 'Your account cannot perform this operation.'
  if (error.code === '23505') return 'A record with those details already exists.'
  const allowed = ['Cannot remove the last active administrator', 'Member access changed. Refresh and try again.', 'Remove administrator privileges before deletion', 'No invitation slots remain', 'Allocation below used slots', 'Allocation exceeds the event limit', 'Invalid event settings', 'Only active invitations can be revoked', 'Invitation invalid or already used', 'Already reversed', 'Inactive or missing member', 'You cannot disable or demote your own account', 'Account not found', 'Member not found']
  return error.message && allowed.includes(error.message) ? error.message : 'The operation could not be saved. Please try again.'
}

export async function mutate(operation: Operation, input: unknown): Promise<{ error?: string; id?: string; access?: MemberAccessDetails }> {
  try {
    const { db, user, mustChangePassword } = await identity(true)
    if (!user) return { error: 'Your portal session has ended. Sign in again.' }
    if (mustChangePassword) return { error: 'Change your temporary password before using the portal.' }
    if (!Object.hasOwn(schemas, operation)) return { error: 'Unknown operation.' }
    if (user.role === 'verification_officer' && operation !== 'confirmCheckIn') return { error: 'Your account cannot perform this operation.' }
    const call = async (name: string, args: Record<string, unknown>) => {
      const { data, error } = await db.rpc(name, args)
      return error ? { error: friendlyDatabaseError(error) } : { id: typeof data === 'string' ? data : undefined }
    }
    const provision = async (address: string, metadata: Record<string, unknown>) => {
      const readiness = await db.rpc('provisioning_available')
      if (readiness.error || readiness.data !== true) return { error: 'Account provisioning is unavailable.' }
      const isMember = metadata.role === 'association_member'
      if (isMember) noStore()
      const loginUrl = isMember ? portalLoginUrl() : undefined
      const credential = isMember ? issueTemporaryCredential() : undefined
      const password = credential?.password ?? randomBytes(32).toString('base64url')
      const admin = adminClient()
      const { data, error } = await admin.auth.admin.createUser({
        email: address, password, email_confirm: true,
        app_metadata: { iwude_provision: {
          ...metadata, actor: user.id,
          ...(credential ? { temporary_fingerprint: credential.fingerprint, credential_revision: credential.revision,
            sealed: credential.sealed } : {}),
        } },
      })
      if (credential && temporaryPolicyRejected(error)) return { error: temporaryPolicyMessage }
      if (!credential && error) {
        const policy = passwordPolicyError(error)
        if (policy) return { error: policy }
      }
      if (error) return { error: error.code === 'email_exists' || error.code === 'user_already_exists' ? 'An account already uses that email address.' : 'Account provisioning could not be confirmed. Check the account list before trying again.' }
      if (loginUrl && credential) {
        const access = data.user ? await readMemberAccessCard(admin, user.id, { authId: data.user.id }, loginUrl, credential.revision) : null
        if (!access?.temporaryPassword) {
          return { error: 'The Auth account may exist, but temporary member access could not be verified. Check the member record and use Share access card before retrying.' }
        }
        return { access }
      }
      const verified = await admin.rpc('provisioning_status', { p_email: address }).single<{
        auth_id: string | null; confirmed: boolean; profile_role: string | null; profile_active: boolean | null
      }>()
      if (verified.error || !data.user || verified.data?.auth_id !== data.user.id || !verified.data.confirmed ||
          verified.data.profile_role !== metadata.role || !verified.data.profile_active) {
        return { error: 'The Auth account may exist, but portal access could not be verified. Ask a project administrator to inspect the Auth account and profile before retrying.' }
      }
      return {}
    }
    switch (operation) {
      case 'createMember': {
        if (!['administrator','registration_officer'].includes(user.role)) return { error: 'You cannot register members.' }
        const v = schemas.createMember.parse(input)
        const reference = v.reference || 'AJR-' + randomUUID().slice(0, 16)
        const duplicate = await db.from('members').select('id').eq('event_id', v.event).eq('reference', reference.toUpperCase()).maybeSingle()
        if (duplicate.error) return { error: 'Unable to check the membership reference.' }
        if (duplicate.data) return { error: 'That membership reference is already in use.' }
        return await provision(v.email, { role: 'association_member', name: [v.firstName,v.lastName].join(' '), event: v.event, reference, title: v.title, first_name: v.firstName, last_name: v.lastName, phone: v.phone })
      }
      case 'provisionMemberAccess': {
        if (user.role !== 'administrator') return { error: 'You cannot provision member access.' }
        const v = schemas.provisionMemberAccess.parse(input)
        const { data, error } = await db.from('members').select('id,email,first_name,last_name,active').eq('id', v.id).maybeSingle()
        const address = email.safeParse(data?.email)
        if (error || !data?.active || !address.success) return { error: 'Activate the member and enter a valid email address before setting up access.' }
        return await provision(address.data, { role: 'association_member', name: [data.first_name, data.last_name].join(' '), attach_member: v.id })
      }
      case 'shareMemberAccessCard': {
        if (!['administrator','registration_officer'].includes(user.role)) return { error: 'You cannot share member access cards.' }
        noStore()
        const v = schemas.shareMemberAccessCard.parse(input)
        const access = await readMemberAccessCard(adminClient(), user.id, { memberId: v.id }, portalLoginUrl())
        return access ? { access } : { error: 'No shareable account was found. Check access and membership status.' }
      }
      case 'resetMemberCredentials': {
        if (user.role !== 'administrator') return { error: 'Only administrators can reset member credentials.' }
        noStore()
        const loginUrl = portalLoginUrl()
        const v = schemas.resetMemberCredentials.parse(input)
        const target = await db.rpc('member_credential_target', { p_member: v.id }).maybeSingle<{
          auth_id: string; credential_version: string | null
        }>()
        if (target.error || !target.data) return { error: 'No active member account is available to reset.' }
        const credential = issueTemporaryCredential()
        const admin = adminClient()
        const { error } = await admin.auth.admin.updateUserById(target.data.auth_id, {
          password: credential.password,
          app_metadata: { iwude_credential_change: {
            kind: 'reset', actor: user.id, revision: credential.revision,
            expected_revision: target.data.credential_version,
            fingerprint: credential.fingerprint, sealed: credential.sealed,
          } },
        })
        if (temporaryPolicyRejected(error)) return { error: temporaryPolicyMessage }
        const access = await readMemberAccessCard(admin, user.id, { authId: target.data.auth_id }, loginUrl, credential.revision)
        if (!access?.temporaryPassword) {
          return { error: 'The reset could not be confirmed. Check Share access card before retrying.' }
        }
        return { access }
      }
      case 'createStaff': {
        if (user.role !== 'administrator') return { error: 'You cannot create staff accounts.' }
        const v = schemas.createStaff.parse(input)
        return await provision(v.email, { role: v.role, name: v.name })
      }
      case 'editMember': {
        const v = schemas.editMember.parse(input)
        return call('edit_member', { p_id: v.id, p_reference: v.reference, p_title: v.title, p_first: v.firstName, p_last: v.lastName, p_phone: v.phone, p_email: v.email || '' })
      }
      case 'issueGuest': {
        const v = schemas.issueGuest.parse(input)
        return call('issue_guest', { p_member: v.id, p_name: v.fullName, p_title: v.title ?? '', p_phone: v.phone || null, p_email: v.email || null })
      }
      case 'adjustAllocation': {
        const v = schemas.adjustAllocation.parse(input)
        return call('adjust_allocation', { p_member: v.id, p_amount: v.amount, p_reason: v.reason })
      }
      case 'cancelInvitation': return call('cancel_invitation', { p_id: schemas.cancelInvitation.parse(input).id })
      case 'confirmCheckIn': return call('confirm_check_in', { p_id: schemas.confirmCheckIn.parse(input).id })
      case 'reverseCheckIn': return call('reverse_check_in', { p_id: schemas.reverseCheckIn.parse(input).id })
      case 'setMemberAdmin': {
        if (user.role !== 'administrator') return { error: 'Only administrators can change member privileges.' }
        const v = schemas.setMemberAdmin.parse(input)
        return call('set_member_administrator', { p_member: v.id, p_admin: v.admin })
      }
      case 'deleteMember': {
        if (user.role !== 'administrator') return { error: 'Only administrators can delete members.' }
        const v = schemas.deleteMember.parse(input)
        const { error } = await db.rpc('delete_member', { p_member: v.id })
        if (!error) return {}
        if (error.code === '40001' || error.code === '40P01') {
          return { error: 'Member data changed during deletion. Please retry.' }
        }
        if (error.code === '23503') {
          return { error: 'A linked record prevented deletion. No changes were saved.' }
        }
        const known = [
          'Member not found',
          'This member owns stored files. Transfer their ownership before deleting the member.',
          'The member Auth account could not be removed.',
        ]
        return { error: known.includes(error.message) ? error.message : 'Unable to confirm member deletion. Refresh the member list before trying again.' }
      }
      case 'setAccess': {
        const v = schemas.setAccess.parse(input)
        return call('manage_account', { p_id: v.id, p_member: v.member, p_active: v.active, p_role: null })
      }
      case 'setRole': {
        const v = schemas.setRole.parse(input)
        return call('manage_account', { p_id: v.id, p_member: false, p_active: null, p_role: v.role })
      }
      case 'resetAccess': {
        const v = schemas.resetAccess.parse(input)
        if (v.member) return { error: 'Use Reset member access to issue a new temporary password.' }
        const args = { p_id: v.id, p_member: v.member }
        const { data, error } = await db.rpc('account_recovery_email', args)
        if (error || typeof data !== 'string') return { error: 'No active account is available for recovery.' }
        const audit = await call('audit_account_recovery', args)
        if (audit.error) return audit
        const recovery = await anonymousClient().auth.resetPasswordForEmail(data)
        return recovery.error ? { error: 'The recovery email could not be sent. Try again later.' } : {}
      }
      case 'updateEvent': {
        const v = schemas.updateEvent.parse(input)
        return call('update_event', { p_id: v.id, p_name: v.name, p_association: v.association, p_date: v.date, p_time: v.time, p_venue: v.venue, p_default: v.defaultAllocation, p_limit: v.allocationLimit })
      }
    }
  } catch (error) {
    return { error: error instanceof z.ZodError ? error.issues[0]?.message ?? 'Check the supplied information.' : error instanceof Error && /NEXT_PUBLIC_APP_URL|MEMBER_CREDENTIAL_ENCRYPTION_KEY/.test(error.message) ? error.message : 'Unable to complete the request right now.' }
  }
}

export interface Verification {
  id: string
  reference: string
  status: 'active' | 'revoked' | 'used'
  full_name: string
  invitation_type: 'member' | 'guest'
  checked_in_at: string | null
}

export async function verifyInvitation(input: string): Promise<{ invitation?: Verification | null; error?: string }> {
  try {
    const { user, db } = await identity(true)
    if (!user || !['administrator','verification_officer'].includes(user.role)) return { error: 'Sign in with an authorized entrance account.' }
    const token = verificationCode(input)
    if (!token) return { invitation: null }
    const { data, error } = await db.rpc('verify_invitation', { p_reference: token.toLowerCase() })
    if (error?.code === "PT429") return { error: "Too many verification attempts. Wait a minute and try again." }
    return error ? { error: friendlyDatabaseError(error) } : { invitation: data?.[0] ?? null }
  } catch {
    return { error: 'Unable to verify that invitation. Check the code and try again.' }
  }
}
