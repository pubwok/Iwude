import WebSocket from 'ws'

/** @type {NonNullable<import('@supabase/supabase-js').SupabaseClientOptions<'public'>['realtime']>} */
export const nodeRealtime = { transport: WebSocket }
