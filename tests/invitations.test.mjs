import assert from 'node:assert/strict'
import test from 'node:test'
import { verificationCode } from '../lib/invitation-code.mjs'

const token = 'a1111111-2222-4333-8444-a55555555555'
const reference = 'IWU26-1234567890abcdef1234567890abcdef'
const url = `https://event.example/invitation/${token}`

test('accepts manual references, manual tokens and invitation links', () => {
  assert.equal(verificationCode(' ' + reference.toUpperCase() + ' '), reference.toLowerCase())
  assert.equal(verificationCode(token.toUpperCase()), token)
  assert.equal(verificationCode(url), token)
  assert.equal(verificationCode(url + '/?share=1'), token)
})

test('accepts exactly ten numeric digits and preserves leading zeros', () => {
  assert.equal(verificationCode(' 0039204716 '), '0039204716')
  for (const input of ['583920471', '58392047160', '58392-04716', '５８３９２０４７１６', 'https://event.example/invitation/5839204716']) {
    assert.equal(verificationCode(input), null)
  }
})

test('rejects unrelated paths, names, credentials and overlong scanner input', () => {
  for (const input of ['A guest name', '', null, 'IWU26-123', `https://event.example/check-in/${token}`,
    `https://user:event@event.example/invitation/${token}`, `javascript:${url}`, url.repeat(20)]) {
    assert.equal(verificationCode(input), null)
  }
})

test('generated QR encodes the invitation URL and the scanner can read it', async (t) => {
  let QRCode
  let jsQR
  try {
    QRCode = (await import('qrcode')).default
    jsQR = (await import('jsqr')).default
  } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error
    t.skip('QR dependencies must be installed')
    return
  }
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' })
  const scale = 5
  const width = (modules.size + 8) * scale
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255)
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      if (!modules.get(y, x)) continue
      for (let row = 0; row < scale; row++) {
        for (let col = 0; col < scale; col++) {
          const index = (((y + 4) * scale + row) * width + (x + 4) * scale + col) * 4
          pixels.fill(0, index, index + 3)
        }
      }
    }
  }
  const decoded = jsQR(pixels, width, width)
  assert.equal(decoded?.data, url)
  assert.equal(verificationCode(decoded?.data), token)
})
