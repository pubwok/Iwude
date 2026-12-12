/** @param {string} loginUrl */
export function portalWhatsAppUrl(loginUrl) {
  const login = new URL(loginUrl)
  // Only a plain, configured sign-in address can be passed through the URL.
  if (login.username || login.password || login.search || login.hash) throw new Error('Invalid portal sign-in link.')
  const url = new URL('https://wa.me/')
  url.searchParams.set('text', `Iwude 2026 · Member Portal Access\nSign in: ${login.href}\nI’m sending your access card separately.`)
  return url.href
}
