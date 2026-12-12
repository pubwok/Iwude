import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt } from 'node:crypto'

const uppercase = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const lowercase = 'abcdefghijkmnopqrstuvwxyz'
const digits = '23456789'
const alphabet = uppercase + lowercase + digits

export function temporaryPassword() {
  // Reject samples missing a required class so the allowed space stays uniform.
  for (;;) {
    const sample = Array.from({ length: 7 }, () => alphabet[randomInt(alphabet.length)]).join('')
    if (/[A-Z]/.test(sample) && /[a-z]/.test(sample) && /[2-9]/.test(sample)) return sample
  }
}

/** @param {string} password */
export function passwordFingerprint(password) {
  return createHash('sha256').update(password).digest('hex')
}

/** @param {string | undefined} input */
export function credentialKey(input) {
  const key = Buffer.from(input ?? '', 'base64')
  if (key.length !== 32 || key.toString('base64') !== input) {
    throw new Error('Set MEMBER_CREDENTIAL_ENCRYPTION_KEY to a 32-byte base64 key.')
  }
  return key
}

/** @param {string} password @param {Buffer} key */
export function keyedFingerprint(password, key) {
  return createHmac('sha256', key).update('iwude:temporary-password-fingerprint\0').update(password).digest('hex')
}

/** @param {string} password @param {string} revision @param {Buffer} key */
export function sealTemporaryPassword(password, revision, key) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(Buffer.from(`iwude:temporary-password:v1:${revision}`))
  const encrypted = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()])
  return [nonce, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.')
}

/** @param {string} sealed @param {string} revision @param {Buffer} key */
export function openTemporaryPassword(sealed, revision, key) {
  const parts = sealed.split('.')
  if (parts.length !== 3) throw new Error('Invalid member credential envelope.')
  const [nonce, tag, encrypted] = parts.map((part) => Buffer.from(part, 'base64url'))
  if (nonce.length !== 12 || tag.length !== 16 || encrypted.length !== 7) throw new Error('Invalid member credential envelope.')
  const decipher = createDecipheriv('aes-256-gcm', key, nonce)
  decipher.setAAD(Buffer.from(`iwude:temporary-password:v1:${revision}`))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
}
