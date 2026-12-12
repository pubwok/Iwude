import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { keyedFingerprint, openTemporaryPassword, sealTemporaryPassword, temporaryPassword } from '../services/supabase/node-credentials.mjs'

const url = process.env.IWUDE_TEST_SUPABASE_URL
const key = process.env.IWUDE_TEST_PUBLISHABLE_KEY
const secret = process.env.IWUDE_TEST_SECRET_KEY
const appUrl = process.env.IWUDE_TEST_APP_URL
const configured = Boolean(url && key && secret)

function assertLocal(target) {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(target).hostname), 'The test suite requires a disposable local instance')
}

test('local Supabase auth, scoped reads, provisioning, allocations and admission', { skip: !configured }, async (t) => {
  assertLocal(url)
  if (appUrl) assertLocal(appUrl)
  const { nodeRealtime } = await import('../services/supabase/node-realtime.mjs')
  const { createClient } = await import('@supabase/supabase-js')
  const { createServerClient } = await import('@supabase/ssr')
  const factory = (apiKey = key) => createClient(url, apiKey, { realtime: nodeRealtime, auth: { persistSession: false, autoRefreshToken: false } })
  const root = factory(secret)
  const anon = factory()
  const stamp = randomUUID().slice(0, 12)
  const password = randomBytes(24).toString('base64url')
  const temporary = temporaryPassword()
  const testEncryptionKey = randomBytes(32)
  const address = (name) => `iwude-${stamp}-${name}@example.com`
  async function success(query) {
    const { data, error } = await query
    assert.equal(error?.code, undefined, 'Expected an authorized successful operation')
    assert.equal(error, null)
    return data
  }
  async function failure(query) {
    assert.ok((await query).error, 'Expected the database to reject the operation')
  }
  async function create(name, payload, credential = password) {
    const email = address(name)
    const { user } = await success(root.auth.admin.createUser({ email, password: credential, email_confirm: true, app_metadata: { iwude_provision: { ...payload, name: `Test ${name}` } } }))
    const browser = factory()
    await success(browser.auth.signInWithPassword({ email, password: credential }))
    return { user, browser, email }
  }
  const existing = await success(root.from('profiles').select('id,email').eq('role', 'administrator').limit(1))
  assert.equal(existing.length, 0, 'Use a fresh disposable Supabase database for this test')
  const admin = await create('admin', { role: 'administrator', bootstrap: true })
  await failure(root.auth.admin.createUser({ email: address('duplicateadmin'), password, email_confirm: true, app_metadata: { iwude_provision: { role: 'administrator', name: 'Duplicate admin', bootstrap: true } } }))
  const initial = await success(root.rpc('provisioning_status', { p_email: admin.email }).single())
  assert.equal(initial.auth_id, admin.user.id)
  assert.equal(initial.confirmed, true)
  assert.equal(initial.profile_role, 'administrator')
  assert.equal(initial.prior_bootstrap, false)
  assert.equal(initial.triggers_ready, true)
  await failure(anon.rpc('provisioning_status', { p_email: admin.email }))
  await failure(admin.browser.rpc('provisioning_status', { p_email: admin.email }))
  const orphan = (await success(root.auth.admin.createUser({ email: address('orphan'), password, email_confirm: true }))).user
  const orphanStatus = () => success(root.rpc('provisioning_status', { p_email: address('orphan') }).single())
  assert.equal((await orphanStatus()).profile_role, null)
  await success(root.auth.admin.updateUserById(orphan.id, { app_metadata: {
    iwude_provision: { role: 'verification_officer', actor: admin.user.id, name: 'Recovered officer' },
  } }))
  assert.equal((await orphanStatus()).profile_role, 'verification_officer')
  assert.equal((await orphanStatus()).auth_id, orphan.id)
  const registrar = await create('registrar', { role: 'registration_officer', actor: admin.user.id })
  const verifier = await create('verifier', { role: 'verification_officer', actor: admin.user.id })
  const secondVerifier = await create('verifier2', { role: 'verification_officer', actor: admin.user.id })
  const event = await success(admin.browser.from('events').select('id').limit(1).single())
  const { error: publicRegistrationError } = await anon.auth.signUp({ email: address('public'), password })
  assert.ok(publicRegistrationError, 'Disable public signup in the local Auth configuration')
  await failure(anon.auth.signInWithPassword({ email: admin.email, password: 'incorrect-password' }))
  assert.equal(await success(admin.browser.rpc('actor_role')), 'administrator')

  const profile = (record) => success(record.browser.from('profiles').select('member_id').eq('id', record.user.id).single())
  const payload = (reference) => {
    const revision = randomUUID()
    return {
      actor: registrar.user.id, role: 'association_member', event: event.id, reference,
      title: '', first_name: 'Test', last_name: 'Member', phone: '00000000000',
      temporary_fingerprint: keyedFingerprint(temporary, testEncryptionKey), credential_revision: revision,
      sealed: sealTemporaryPassword(temporary, revision, testEncryptionKey),
    }
  }
  const member = await create('member', payload(`T-${stamp}`), temporary)
  const other = await create('other', payload(`O-${stamp}`), temporary)
  const id = (await profile(member)).member_id
  const otherId = (await profile(other)).member_id
  await failure(root.auth.admin.createUser({ email: address('duplicate'), password: temporary, email_confirm: true, app_metadata: { iwude_provision: { ...payload(`T-${stamp}`), name: 'Duplicate Member' } } }))
  await failure(anon.auth.signInWithPassword({ email: address('duplicate'), password }))
  const state = (account) => account.browser.rpc('portal_access_state')
  const signIn = (account, replacement) => success(account.browser.auth.signInWithPassword({ email: account.email, password: replacement }))
  const receipt = (account) => success(root.rpc('member_access_receipt', { p_auth: account.user.id }).single())
  assert.equal(await success(state(member)), 'password_change_required')
  const accessCard = (actorId, memberId) => root.rpc('member_access_card', { p_actor: actorId, p_member: memberId, p_auth: null })
  const initialCard = await success(accessCard(registrar.user.id, id).single())
  const reshared = await success(accessCard(admin.user.id, id).single())
  assert.equal(initialCard.card_status, 'temporary')
  assert.equal(initialCard.envelope, reshared.envelope)
  assert.equal(initialCard.credential_version, reshared.credential_version)
  assert.equal(openTemporaryPassword(reshared.envelope, reshared.credential_version, testEncryptionKey), temporary)
  await success(registrar.browser.auth.signOut({ scope: 'local' }))
  await signIn(registrar, password)
  const afterOperatorLogin = await success(accessCard(registrar.user.id, id).single())
  assert.equal(afterOperatorLogin.credential_version, initialCard.credential_version)
  assert.equal(openTemporaryPassword(afterOperatorLogin.envelope, afterOperatorLogin.credential_version, testEncryptionKey), temporary)
  assert.notEqual(initialCard.envelope, temporary)
  assert.deepEqual(await success(accessCard((await create('another-registrar', { role: 'registration_officer', actor: admin.user.id })).user.id, id)), [])
  await failure(accessCard(member.user.id, id))
  await failure(member.browser.rpc('member_access_card', { p_actor: admin.user.id, p_member: id, p_auth: null }))
  await failure(member.browser.from('member_sealed_credentials').select('envelope'))
  assert.deepEqual(await success(member.browser.from('members').select('id').eq('id', id)), [])
  await failure(member.browser.rpc('issue_guest', { p_member: id, p_name: 'Blocked guest' }))
  await failure(member.browser.from('profiles').update({ must_change_password: false }).eq('id', member.user.id))
  await failure(registrar.browser.rpc('member_credential_target', { p_member: id }))
  await failure(member.browser.rpc('member_credential_target', { p_member: otherId }))
  await failure(member.browser.from('member_temporary_fingerprints').select('fingerprint'))
  await failure(member.browser.rpc('member_access_receipt', { p_auth: member.user.id }))
  assert.equal(await success(member.browser.rpc('is_member_temporary_password', { p_fingerprint: keyedFingerprint(temporary, testEncryptionKey) })), true)
  if (appUrl) {
    const cookie = await cookieFor(member.email, temporary)
    for (const path of ['/', '/member']) {
      const response = await fetch(new URL(path, appUrl), { redirect: 'manual', headers: { cookie } })
      assert.equal(new URL(response.headers.get('location'), appUrl).pathname, '/change-password')
    }
  }
  const updateCredential = async (account, kind, next, expectedRevision) => {
    const revision = randomUUID()
    return root.auth.admin.updateUserById(account.user.id, {
      password: next,
      app_metadata: { iwude_credential_change: {
        kind, actor: admin.user.id, revision, expected_revision: expectedRevision,
        fingerprint: keyedFingerprint(next, testEncryptionKey),
        ...(kind === 'reset' ? { sealed: sealTemporaryPassword(next, revision, testEncryptionKey) } : {}),
      } },
    })
  }
  const setAdmin = (actor, enabled) => actor.browser.rpc('set_member_administrator', { p_member: id, p_admin: enabled })
  await failure(setAdmin(verifier, true))
  await failure(setAdmin(registrar, true))
  await success(setAdmin(admin, true))
  assert.equal(await success(state(member)), 'password_change_required')
  assert.equal(await success(member.browser.rpc('actor_role')), null)
  assert.deepEqual(await success(accessCard(registrar.user.id, id)), [])
  const initialReceipt = await receipt(member)
  const memberPassword = 'Member!' + randomBytes(24).toString('base64url')
  await failure(updateCredential(member, 'complete', temporary, initialReceipt.credential_version))
  await success(updateCredential(member, 'complete', memberPassword, initialReceipt.credential_version))
  await failure(anon.auth.signInWithPassword({ email: member.email, password: temporary }))
  await signIn(member, memberPassword)
  assert.equal(await success(state(member)), 'ready')
  assert.equal(await success(member.browser.rpc('actor_role')), 'administrator')
  assert.equal(await success(member.browser.rpc('actor_member')), id)
  await failure(setAdmin(member, false))
  await success(setAdmin(admin, false))
  assert.equal(await success(member.browser.rpc('actor_role')), 'association_member')
  await failure(setAdmin(member, true))
  const activated = await success(accessCard(admin.user.id, id).single())
  assert.equal(activated.card_status, 'activated')
  assert.equal(activated.envelope, null)

  const limited = await create('rate-limited', payload(`L-${stamp}`), temporary)
  const portalAttempt = (client, email) => client.rpc('allow_portal_password_attempt', { p_email: email })
  await failure(portalAttempt(anon, limited.email))
  await failure(portalAttempt(limited.browser, limited.email))
  for (let i = 0; i < 5; i++) assert.equal(await success(portalAttempt(root, limited.email.toUpperCase())), true)
  assert.equal(await success(portalAttempt(root, limited.email)), false)
  assert.equal(await success(portalAttempt(root, admin.email)), true)
  // Supabase Auth does not invoke the portal limiter.
  await signIn(limited, temporary)
  assert.equal(await success(state(limited)), 'password_change_required')
  const limitedMemberId = (await profile(limited)).member_id
  await success(admin.browser.rpc('manage_account', { p_id: limitedMemberId, p_member: true, p_active: false, p_role: null }))
  assert.deepEqual(await success(accessCard(admin.user.id, limitedMemberId)), [])
  const deactivated = await anon.auth.signInWithPassword({ email: limited.email, password: temporary })
  assert.ok(deactivated.error, 'Deactivated members must not receive a fresh Auth session')
  const otherFirstPassword = 'Member!' + randomBytes(24).toString('base64url')
  await success(updateCredential(other, 'complete', otherFirstPassword, (await receipt(other)).credential_version))
  const oldSession = (await signIn(other, otherFirstPassword)).session.access_token
  const oldToken = createClient(url, key, { realtime: nodeRealtime, accessToken: async () => oldSession })
  const priorInvitation = await success(other.browser.from('invitations').select('id,reference').eq('member_id', otherId).single())
  const priorAllocation = await success(other.browser.from('members').select('id,allocation,reference').eq('id', otherId).single())
  const resetPassword = temporaryPassword()
  const previous = await receipt(other)
  await failure(root.auth.admin.updateUserById(other.user.id, { app_metadata: { iwude_credential_change: {
    kind: 'reset', actor: admin.user.id, revision: randomUUID(), expected_revision: previous.credential_version,
    fingerprint: keyedFingerprint(resetPassword, testEncryptionKey),
  } } }))
  await success(updateCredential(other, 'reset', resetPassword, previous.credential_version))
  assert.equal(await success(oldToken.rpc('portal_access_state')), 'session_expired')
  await failure(oldToken.rpc('issue_guest', { p_member: otherId, p_name: 'Stale session' }))
  await failure(anon.auth.signInWithPassword({ email: other.email, password: otherFirstPassword }))
  await signIn(other, resetPassword)
  assert.equal(await success(state(other)), 'password_change_required')
  await success(updateCredential(other, 'complete', 'Member!' + randomBytes(24).toString('base64url'), (await receipt(other)).credential_version))
  assert.deepEqual(await success(admin.browser.from('invitations').select('id,reference').eq('member_id', otherId).single()), priorInvitation)
  assert.deepEqual(await success(admin.browser.from('members').select('id,allocation,reference').eq('id', otherId).single()), priorAllocation)
  const credentialAudit = await success(admin.browser.from('audit_logs').select('action').eq('target_id', otherId))
  assert.ok(credentialAudit.some(({ action }) => action === 'member_access_reset'))
  assert.ok(credentialAudit.some(({ action }) => action === 'member_password_changed'))
  const personal = await success(member.browser.from('invitations').select('status,guest_id,reference').eq('member_id', id).single())
  assert.equal(personal.guest_id, null)
  assert.equal(personal.status, 'active')
  assert.match(personal.reference, /^[0-9]{10}$/)
  const original = await success(admin.browser.from('members').select('allocation').eq('id', id).single())
  const defaults = await success(admin.browser.from('events').select('default_allocation').eq('id', event.id).single())
  assert.equal(original.allocation, defaults.default_allocation)

  const adjust = (browser, delta) => browser.rpc('adjust_allocation', { p_member: id, p_amount: delta, p_reason: 'Testing allocations' })
  const issue = (browser, owner, name) => browser.rpc('issue_guest', { p_member: owner, p_name: name, p_phone: '00000000000', p_email: address('guest') })
  await failure(adjust(registrar.browser, 1))
  await failure(registrar.browser.from('members').update({ allocation: 20 }).eq('id', id))
  await failure(issue(registrar.browser, id, 'Officer guest'))
  await failure(issue(member.browser, otherId, 'Cross-member guest'))
  assert.deepEqual(await success(other.browser.from('members').select('id').eq('id', id)), [])
  if (original.allocation !== 1) await success(adjust(admin.browser, 1 - original.allocation))
  const competing = await Promise.all([issue(member.browser, id, 'Guest One'), issue(member.browser, id, 'Guest Two')])
  const accepted = competing.filter(({ error }) => !error)
  assert.equal(accepted.length, 1)
  const invitationId = accepted[0].data
  const benefits = () => success(member.browser.from('invitations').select('id,token,reference,guest_id,status').eq('member_id', id).order('id'))
  const beforePromotion = await benefits()
  await success(setAdmin(admin, true))
  assert.deepEqual(await benefits(), beforePromotion)
  await success(setAdmin(admin, false))
  assert.deepEqual(await benefits(), beforePromotion)
  await failure(adjust(member.browser, 1))
  await failure(adjust(verifier.browser, 1))
  await failure(issue(verifier.browser, id, 'Officer guest'))
  await failure(issue(member.browser, id, 'Guest Three'))
  await failure(adjust(admin.browser, -1))
  assert.deepEqual(await success(other.browser.from('invitations').select('id').eq('id', invitationId)), [])
  assert.deepEqual(await success(verifier.browser.from('invitations').select('id').eq('id', invitationId)), [])
  await failure(anon.from('invitations').select('id'))

  const invitation = await success(member.browser.from('invitations').select('id,token,reference').eq('id', invitationId).single())
  assert.match(invitation.reference, /^[0-9]{10}$/)
  assert.notEqual(invitation.reference, personal.reference)
  const legacy = `IWU26-${randomUUID().replaceAll('-', '')}`
  await success(root.from('invitations').update({ legacy_reference: legacy }).eq('id', invitationId))
  await failure(verifier.browser.from('invitation_verification_limits').select('*'))
  for (const code of [legacy.toLowerCase(), invitation.reference]) {
    const [match] = await success(verifier.browser.rpc('verify_invitation', { p_reference: code }))
    assert.equal(match.id, invitationId)
    assert.equal(match.reference, invitation.reference)
  }
  const [card] = await success(anon.rpc('public_invitation', { p_token: invitation.token }))
  assert.deepEqual(Object.keys(card).sort(), ['association','event_date','event_name','event_time','full_name','invitation_type','reference','status','venue'].sort())
  assert.equal(card.status, 'active')
  assert.equal(card.reference, invitation.reference)
  assert.deepEqual(await success(anon.rpc('public_invitation', { p_token: randomUUID() })), [])
  await failure(member.browser.rpc('verify_invitation', { p_reference: invitation.reference }))
  const [verification] = await success(verifier.browser.rpc('verify_invitation', { p_reference: invitation.token }))
  assert.equal(verification.status, 'active')
  assert.equal(verification.checked_in_at, null)
  const admissions = await Promise.all([verifier, secondVerifier].map(({ browser }) => browser.rpc('confirm_check_in', { p_id: invitationId })))
  assert.equal(admissions.filter(({ error }) => !error).length, 1)
  const used = await success(admin.browser.from('check_ins').select('id,verified_by,checked_in_at').eq('invitation_id', invitationId).single())
  assert.ok(used.checked_in_at && [verifier.user.id, secondVerifier.user.id].includes(used.verified_by))
  await failure(member.browser.rpc('cancel_invitation', { p_id: invitationId }))
  await failure(verifier.browser.rpc('reverse_check_in', { p_id: used.id }))
  await success(admin.browser.rpc('reverse_check_in', { p_id: used.id }))
  await failure(admin.browser.rpc('reverse_check_in', { p_id: used.id }))
  await failure(other.browser.rpc('cancel_invitation', { p_id: invitationId }))
  await success(member.browser.rpc('cancel_invitation', { p_id: invitationId }))
  assert.equal((await success(anon.rpc('public_invitation', { p_token: invitation.token })))[0].status, 'revoked')
  await success(issue(member.browser, id, 'Replacement Guest'))
  const verify = () => secondVerifier.browser.rpc('verify_invitation', { p_reference: invitation.reference })
  for (let attempt = 0; attempt < 60; attempt++) await success(verify())
  assert.equal((await verify()).error?.code, 'PT429')


  async function cookieFor(email, credential = password) {
    const jar = new Map()
    const client = createServerClient(url, key, { realtime: nodeRealtime, cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (entries) => entries.forEach(({ name, value }) => jar.set(name, value)),
    } })
    await success(client.auth.signInWithPassword({ email, password: credential }))
    return [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
  }
  const disabledMemberCookie = appUrl ? await cookieFor(member.email, memberPassword) : undefined
  if (appUrl) {
    const response = await fetch(new URL('/', appUrl), { redirect: 'manual', headers: { cookie: disabledMemberCookie } })
    assert.equal(new URL(response.headers.get('location'), appUrl).pathname, '/member')
  }
  if (appUrl) {
    const visit = (path) => fetch(new URL(path, appUrl), { redirect: 'manual', headers: { cookie: disabledMemberCookie } })
    const destination = (response) => new URL(response.headers.get('location'), appUrl).pathname
    assert.equal(destination(await visit('/dashboard')), '/member')
    await success(setAdmin(admin, true))
    assert.equal(destination(await visit('/')), '/dashboard')
    assert.equal((await visit('/dashboard')).status, 200)
    assert.equal((await visit('/member')).status, 200)
    await success(setAdmin(admin, false))
    assert.equal(destination(await visit('/dashboard')), '/member')
  }
  await success(admin.browser.rpc('manage_account', { p_id: id, p_member: true, p_active: false, p_role: null }))
  assert.equal(await success(member.browser.rpc('actor_role')), null)
  assert.deepEqual(await success(member.browser.from('members').select('id').eq('id', id)), [])
  await failure(issue(member.browser, id, 'Disabled account'))
  const audit = await success(admin.browser.from('audit_logs').select('action').in('target_id', [id, invitationId, used.id]))
  for (const action of ['member_promoted','member_admin_removed','member_registered','allocation_adjusted','guest_issued','checked_in','check_in_reversed','invitation_revoked','account_disabled']) {
    if (action !== 'allocation_adjusted' || original.allocation !== 1) assert.ok(audit.some((entry) => entry.action === action), action)
  }

  await t.test('administrator deletion invalidates invitations and preserves admissions and audit history', async () => {
    const temporaryMember = await create('delete-target', payload(`D-${stamp}`), temporary)
    const targetId = (await profile(temporaryMember)).member_id
    const remove = (browser, memberId = targetId) => browser.rpc('delete_member', { p_member: memberId })
    await failure(remove(registrar.browser))
    await failure(remove(verifier.browser))
    await failure(remove(temporaryMember.browser))
    await failure(remove(anon))
    const pendingCard = await success(accessCard(admin.user.id, targetId).single())
    assert.equal(pendingCard.card_status, 'temporary')
    assert.ok(pendingCard.envelope)

    const allocation = await success(admin.browser.from('members').select('allocation,reference').eq('id', targetId).single())
    await success(admin.browser.rpc('adjust_allocation', { p_member: targetId, p_amount: 1, p_reason: 'Deletion fixture' }))
    const guestInviteId = await success(issue(admin.browser, targetId, 'Archived Guest'))
    const invitationsToRemove = await success(admin.browser.from('invitations').select('id,token,reference,guest_id').eq('member_id', targetId))
    const personalInvite = invitationsToRemove.find((row) => row.guest_id === null)
    assert.equal(invitationsToRemove.length, 2)
    const reversedId = await success(verifier.browser.rpc('confirm_check_in', { p_id: personalInvite.id }))
    await success(admin.browser.rpc('reverse_check_in', { p_id: reversedId }))
    const historicalId = await success(verifier.browser.rpc('confirm_check_in', { p_id: guestInviteId }))
    const priorAdmits = await success(admin.browser.from('check_ins').select('id,invitation_id,verified_by,checked_in_at,reversed_at,reversed_by').in('id', [historicalId, reversedId]).order('id'))

    const countMembers = async () => {
      const result = await admin.browser.from('members').select('id', { count: 'exact', head: true }).eq('event_id', event.id)
      assert.equal(result.error, null)
      return result.count
    }
    const before = await countMembers()
    const staleToken = (await signIn(temporaryMember, temporary)).session.access_token
    const stale = createClient(url, key, { realtime: nodeRealtime, accessToken: async () => staleToken })
    await success(remove(admin.browser))
    await success(remove(admin.browser))
    assert.equal(await countMembers(), before - 1)
    assert.deepEqual(await success(admin.browser.from('members').select('id').eq('id', targetId)), [])
    assert.deepEqual(await success(admin.browser.from('guests').select('id').eq('member_id', targetId)), [])
    assert.deepEqual(await success(admin.browser.from('invitations').select('id').eq('member_id', targetId)), [])
    assert.deepEqual(await success(admin.browser.from('profiles').select('id').eq('id', temporaryMember.user.id)), [])
    assert.deepEqual(await success(accessCard(admin.user.id, targetId)), [])
    await failure(root.auth.admin.getUserById(temporaryMember.user.id))
    await failure(anon.auth.signInWithPassword({ email: temporaryMember.email, password: temporary }))
    assert.equal(await success(stale.rpc('actor_role')), null)
    await failure(stale.rpc('issue_guest', { p_member: targetId, p_name: 'Stale member' }))
    for (const oldInvitation of invitationsToRemove) {
      assert.deepEqual(await success(anon.rpc('public_invitation', { p_token: oldInvitation.token })), [])
      assert.deepEqual(await success(verifier.browser.rpc('verify_invitation', { p_reference: oldInvitation.reference })), [])
      await failure(verifier.browser.rpc('confirm_check_in', { p_id: oldInvitation.id }))
    }
    const archived = await success(admin.browser.from('archived_check_ins').select('id,invitation_id,verified_by,checked_in_at,reversed_at,reversed_by').in('id', [historicalId, reversedId]).order('id'))
    assert.deepEqual(archived, priorAdmits)
    assert.deepEqual(await success(registrar.browser.from('archived_check_ins').select('id').eq('id', historicalId)), [])
    await failure(admin.browser.rpc('reverse_check_in', { p_id: historicalId }))
    const adjustment = await success(admin.browser.from('allocation_adjustments').select('member_id,previous_allocation,new_allocation').eq('deleted_member_reference', allocation.reference).single())
    assert.deepEqual(adjustment, { member_id: null, previous_allocation: allocation.allocation, new_allocation: allocation.allocation + 1 })
    const deletionAudit = await success(admin.browser.from('audit_logs').select('actor_id,target_member_reference').eq('action', 'member_deleted').eq('target_id', targetId).single())
    assert.deepEqual(deletionAudit, { actor_id: admin.user.id, target_member_reference: allocation.reference })
    assert.ok((await success(admin.browser.from('audit_logs').select('action').eq('target_id', guestInviteId))).some((entry) => entry.action === 'checked_in'))
    assert.equal((await success(admin.browser.from('members').select('id').eq('id', otherId).single())).id, otherId)
    assert.equal((await success(admin.browser.from('invitations').select('id').eq('id', priorInvitation.id).single())).id, priorInvitation.id)
  })

  await t.test('server route guards use the authenticated role and honor disabled accounts', { skip: !appUrl }, async () => {
    const visit = (path, cookie = '') => fetch(new URL(path, appUrl), { redirect: 'manual', headers: { cookie } })
    const location = (response) => new URL(response.headers.get('location'), appUrl).pathname
    assert.equal((await visit('/')).status, 200)
    for (const path of ['/login', '/member/login', '/staff/login', '/member-login', '/staff-login']) {
      const response = await visit(path)
      assert.ok([307, 308].includes(response.status))
      assert.equal(location(response), '/')
    }
    assert.equal(location(await visit('/dashboard')), '/')
    assert.equal(location(await visit('/member')), '/')
    assert.equal(location(await visit('/check-in')), '/')
    const registrationCookie = await cookieFor(registrar.email)
    assert.equal(location(await visit('/', registrationCookie)), '/dashboard/members')
    assert.equal(location(await visit('/', await cookieFor(admin.email))), '/dashboard')
    assert.equal(location(await visit('/', await cookieFor(verifier.email))), '/check-in')
    assert.equal(location(await visit('/dashboard/users', registrationCookie)), '/dashboard/members')
    assert.equal((await visit('/dashboard/members', registrationCookie)).status, 200)
    assert.equal(location(await visit('/dashboard/members', await cookieFor(verifier.email))), '/check-in')
    assert.equal(location(await visit('/member', disabledMemberCookie)), '/')
    assert.equal((await visit('/dashboard', await cookieFor(admin.email))).status, 200)
  })
})
