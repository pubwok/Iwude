import { nodeRealtime } from '@/services/supabase/node-realtime.mjs'
import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { rolesForPrivatePath, routeForRole } from '@/lib/event'
import { publicConfig } from '@/services/supabase/config'

export async function proxy(request: NextRequest) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) return NextResponse.next()
  const { url, key } = publicConfig()
  let response = NextResponse.next({ request })
  const supabase = createServerClient(url, key, {
    realtime: nodeRealtime,
    cookieOptions: { httpOnly: true },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values: { name: string; value: string; options: CookieOptions }[]) {
        values.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        response.headers.set('Cache-Control', 'private, no-store')
      },
    },
  })
  const { data: claims, error: claimsError } = await supabase.auth.getClaims()
  const allowed = rolesForPrivatePath(request.nextUrl.pathname)
  function redirectTo(path: string) {
    const destination = NextResponse.redirect(new URL(path, request.url))
    for (const cookie of response.cookies.getAll()) destination.cookies.set(cookie)
    destination.headers.set('Cache-Control', 'private, no-store')
    return destination
  }

  if (allowed && !(claimsError?.status && claimsError.status >= 500)) {
    if (!claims?.claims.sub) return redirectTo('/?reason=session')
    const { data: access, error: accessError } = await supabase.rpc('portal_access_state')
    if (!accessError) {
      if (access === 'password_change_required') return redirectTo('/change-password')
      if (access === 'session_expired') return redirectTo('/?reason=session')
      if (!access) return redirectTo('/?reason=disabled')
      const { data: role, error } = await supabase.rpc('actor_role')
      if (!error && role && !allowed.includes(role)) {
        const linked = role === 'administrator' && allowed.includes('association_member') && (await supabase.rpc('actor_member')).data
        if (!linked) return redirectTo(routeForRole(role))
      }
    }
  }
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}

export const config = { matcher: ['/dashboard/:path*', '/member/:path*', '/check-in', '/', '/login', '/reset-password', '/change-password'] }
