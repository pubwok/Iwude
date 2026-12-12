import assert from 'node:assert/strict'
import test from 'node:test'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { nodeRealtime } from '../services/supabase/node-realtime.mjs'

test('Supabase server clients initialize without a native WebSocket', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket')
  const url = 'http://127.0.0.1:54321'
  const key = 'unused-test-key'
  try {
    Object.defineProperty(globalThis, 'WebSocket', { value: undefined, configurable: true })
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: nodeRealtime,
    })
    const ssr = createServerClient(url, key, {
      cookies: { getAll: () => [], setAll: () => {} },
      realtime: nodeRealtime,
    })
    assert.equal(client.realtime.transport, nodeRealtime.transport)
    assert.equal(ssr.realtime.transport, nodeRealtime.transport)
    assert.equal(globalThis.WebSocket, undefined)
  } finally {
    if (previous) Object.defineProperty(globalThis, 'WebSocket', previous)
    else delete globalThis.WebSocket
  }
})
