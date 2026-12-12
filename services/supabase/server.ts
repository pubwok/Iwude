import 'server-only'
import { nodeRealtime } from './node-realtime.mjs'
import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { publicConfig } from './config'

type CookieChange = { name: string; value: string; options: CookieOptions }
const privateFetch: typeof fetch = (input, init) => fetch(input, { ...init, cache: 'no-store' })

export async function serverClient(writable = false) {
  const { url, key } = publicConfig()
  const jar = await cookies()
  return createServerClient(url, key, {
    realtime: nodeRealtime,
    global: { fetch: privateFetch },
    cookieOptions: { httpOnly: true },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (values: CookieChange[]) => {
        if (writable) values.forEach(({ name, value, options }) => jar.set(name, value, options))
      },
    },
  })
}

export function anonymousClient() {
  const { url, key } = publicConfig()
  return createClient(url, key, { realtime: nodeRealtime, auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: privateFetch } })
}
