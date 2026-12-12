import 'server-only'
import { nodeRealtime } from './node-realtime.mjs'
import { createClient } from '@supabase/supabase-js'
import { publicConfig } from './config'

export function adminClient() {
  const secret = process.env.SUPABASE_SECRET_KEY
  if (!secret?.startsWith('sb_secret_')) throw new Error('Account provisioning is unavailable.')
  return createClient(publicConfig().url, secret, { realtime: nodeRealtime, auth: { persistSession: false, autoRefreshToken: false } })
}
