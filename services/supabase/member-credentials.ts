import 'server-only'

import { randomUUID } from 'node:crypto'
import { passwordPolicyError } from '@/lib/password-policy.mjs'
import type { MemberAccessDetails } from '@/types/domain'
import { adminClient } from './admin'
import type { serverClient } from './server'
import { credentialKey, keyedFingerprint, openTemporaryPassword, passwordFingerprint, sealTemporaryPassword, temporaryPassword } from './node-credentials.mjs'

type MemberReceipt = {
  email: string
  name: string
  reference: string
  allocation: number
  must_change_password: boolean
  credential_version: string
}

export async function memberReceipt(admin: ReturnType<typeof adminClient>, authId: string) {
  const { data, error } = await admin.rpc('member_access_receipt', { p_auth: authId }).maybeSingle<MemberReceipt>()
  return error ? null : data
}

type CardRecord = {
  auth_id: string
  email: string
  name: string
  reference: string
  allocation: number
  credential_version: string | null
  card_status: MemberAccessDetails['status']
  envelope: string | null
}

function encryptionKey() {
  const key = process.env.MEMBER_CREDENTIAL_ENCRYPTION_KEY
  if (key && key === process.env.SUPABASE_SECRET_KEY) throw new Error('Use a separate MEMBER_CREDENTIAL_ENCRYPTION_KEY.')
  return credentialKey(key)
}

export function issueTemporaryCredential() {
  const key = encryptionKey()
  const password = temporaryPassword()
  const revision = randomUUID()
  return {
    password, revision,
    sealed: sealTemporaryPassword(password, revision, key),
    fingerprint: keyedFingerprint(password, key),
  }
}

export async function readMemberAccessCard(
  admin: ReturnType<typeof adminClient>, actor: string, target: { memberId: string } | { authId: string },
  loginUrl: string, expectedRevision?: string,
): Promise<MemberAccessDetails | null> {
  const { data, error } = await admin.rpc('member_access_card', {
    p_actor: actor, p_member: 'memberId' in target ? target.memberId : null, p_auth: 'authId' in target ? target.authId : null,
  }).maybeSingle<CardRecord>()
  if (error || !data || (expectedRevision && (data.credential_version !== expectedRevision || data.card_status !== 'temporary'))) return null
  const status = data.card_status
  return {
    email: data.email, name: data.name, reference: data.reference, allocation: data.allocation,
    loginUrl, status,
    temporaryPassword: status === 'temporary' && data.envelope && data.credential_version
      ? openTemporaryPassword(data.envelope, data.credential_version, encryptionKey()) : undefined,
  }
}

export function temporaryPolicyRejected(error?: { code?: string; message?: string } | null) {
  return error?.code === 'weak_password' || (error?.code === 'validation_failed' && /password/i.test(error.message ?? ''))
}

export const temporaryPolicyMessage = 'Supabase rejected the temporary password. Its project policy must permit seven characters with uppercase, lowercase and digits, without required symbols. No policy was changed.'

export async function completeMemberPassword(db: Awaited<ReturnType<typeof serverClient>>, authId: string, expectedRevision: string, password: string) {
  const legacyFingerprint = passwordFingerprint(password)
  const fingerprint = process.env.MEMBER_CREDENTIAL_ENCRYPTION_KEY
    ? keyedFingerprint(password, encryptionKey()) : legacyFingerprint
  const reuse = await db.rpc('is_member_temporary_password', { p_fingerprint: fingerprint })
  if (reuse.error) return { error: 'Unable to verify the temporary password policy. Try again.' }
  if (reuse.data === true) return { error: 'Choose a password different from your temporary password.' }

  const admin = adminClient()
  const revision = randomUUID()
  const result = await admin.auth.admin.updateUserById(authId, {
    password,
    app_metadata: { iwude_credential_change: { kind: 'complete', revision, expected_revision: expectedRevision, fingerprint, legacy_fingerprint: legacyFingerprint } },
  })
  const verified = await memberReceipt(admin, authId)
  if (verified?.credential_version === revision && !verified.must_change_password) return {}
  return {
    error: passwordPolicyError(result.error) ?? 'Unable to confirm the change. If your session ends, try signing in with your new password. Contact the planning committee if neither password works.',
  }
}
