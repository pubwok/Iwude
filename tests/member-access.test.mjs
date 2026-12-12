import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { credentialKey, keyedFingerprint, openTemporaryPassword, sealTemporaryPassword, temporaryPassword } from '../services/supabase/node-credentials.mjs'
import { portalWhatsAppUrl } from '../lib/member-access-sharing.mjs'

test('temporary member passwords are exactly seven unambiguous characters', () => {
  const passwords = new Set(Array.from({ length: 128 }, temporaryPassword))
  assert.equal(passwords.size, 128)
  for (const password of passwords) {
    assert.match(password, /^[A-HJ-NP-Za-km-z2-9]{7}$/)
    for (const pattern of [/[A-Z]/, /[a-z]/, /[2-9]/]) assert.match(password, pattern)
  }
})

test('credential encryption uses a fresh nonce and authenticates the key and revision', () => {
  const rawKey = randomBytes(32).toString('base64')
  const key = credentialKey(rawKey)
  const password = temporaryPassword()
  const revision = randomUUID()
  const sealed = sealTemporaryPassword(password, revision, key)
  const second = sealTemporaryPassword(password, revision, key)
  assert.match(sealed, /^[\w-]{16}\.[\w-]{22}\.[\w-]{10}$/)
  assert.notEqual(sealed.split('.')[0], second.split('.')[0])
  assert.equal(openTemporaryPassword(sealed, revision, key), password)
  assert.throws(() => openTemporaryPassword(sealed, randomUUID(), key))
  assert.throws(() => openTemporaryPassword(sealed, revision, randomBytes(32)))
  const parts = sealed.split('.')
  parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1)
  assert.throws(() => openTemporaryPassword(parts.join('.'), revision, key))
  assert.throws(() => credentialKey('not-a-key'))
  assert.notEqual(keyedFingerprint(password, key), keyedFingerprint(password, randomBytes(32)))
})

test('WhatsApp shares a plain portal link and rejects credential-bearing URL parts', () => {
  const portal = 'https://iwude.example/'
  const share = new URL(portalWhatsAppUrl(portal))
  assert.equal(share.origin, 'https://wa.me')
  assert.ok(share.searchParams.get('text').includes(portal))
  for (const unsafe of [portal + '?password=blocked', portal + '#token=blocked', 'https://name:secret@iwude.example/']) {
    assert.throws(() => portalWhatsAppUrl(unsafe), /Invalid portal sign-in link/)
  }
})

test('new passwords reject five characters, accept six without composition rules, and cap UTF-8 length', async () => {
  const { newPasswordSchema } = await import('../lib/password-policy.mjs')
  for (const password of ['abcdef', '234567', '!!!!!!', 'é'.repeat(6), '😀'.repeat(6), 'a'.repeat(72), 'é'.repeat(36)]) {
    assert.equal(newPasswordSchema.safeParse(password).success, true)
  }
  for (const password of ['abcde', '😀'.repeat(5), 'a'.repeat(73), 'é'.repeat(37)]) {
    assert.equal(newPasswordSchema.safeParse(password).success, false)
  }
})

test('reports a stricter Supabase password minimum explicitly', async () => {
  const { passwordPolicyError } = await import('../lib/password-policy.mjs')
  assert.equal(passwordPolicyError({ code: 'weak_password', message: 'Password should be at least 8 characters.' }),
    'Supabase Auth requires at least 8 characters for this project.')
  assert.equal(passwordPolicyError({ code: 'invalid_credentials' }), undefined)
})
