export function portalLoginUrl() {
  const configured = process.env.NEXT_PUBLIC_APP_URL
  if (!configured) throw new Error('Set NEXT_PUBLIC_APP_URL to the public application URL before issuing access.')
  let url: URL
  try {
    url = new URL(configured)
  } catch {
    throw new Error('NEXT_PUBLIC_APP_URL must be a valid public application URL.')
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('NEXT_PUBLIC_APP_URL must be a valid public application URL.')
  }
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('The public application URL must use HTTPS.')
  }
  return new URL('/', url).href
}
