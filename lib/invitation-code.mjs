const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const reference = /^IWU26-[0-9a-f]{32}$/i

export function verificationCode(input) {
  if (typeof input !== 'string' || input.length > 500) return null
  let code = input.trim()
  if (/^https?:\/\//i.test(code)) {
    try {
      const url = new URL(code)
      const match = url.pathname.match(/^\/invitation\/([^/]+)\/?$/)
      if (!match || url.username || url.password || !uuid.test(match[1])) return null
      code = match[1]
    } catch {
      return null
    }
  }
  return /^[0-9]{10}$/.test(code) || uuid.test(code) || reference.test(code) ? code.toLowerCase() : null
}
