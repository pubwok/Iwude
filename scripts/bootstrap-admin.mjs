import { randomUUID } from 'node:crypto'
import { nodeRealtime } from '../services/supabase/node-realtime.mjs'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { newPasswordSchema, passwordPolicyError, passwordRequirements } from '../lib/password-policy.mjs'

const [mode, ...extra] = process.argv.slice(2)
if (extra.length || (mode && !['--diagnose', '--resume-existing'].includes(mode))) {
  console.error('Usage: npm run bootstrap:admin -- [--diagnose | --resume-existing]')
  process.exit(1)
}

const settings = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  SUPABASE_SECRET_KEY: z.string().startsWith('sb_secret_'),
  IWUDE_ADMIN_EMAIL: z.string().trim().email().transform((email) => email.toLowerCase()),
  IWUDE_ADMIN_NAME: z.string().trim().min(2).max(150).optional(),
  IWUDE_ADMIN_PASSWORD: newPasswordSchema.optional(),
}).safeParse({
  ...process.env,
  IWUDE_ADMIN_NAME: mode === '--diagnose' ? undefined : process.env.IWUDE_ADMIN_NAME,
  IWUDE_ADMIN_PASSWORD: mode ? undefined : process.env.IWUDE_ADMIN_PASSWORD,
})

if (!settings.success || (mode !== '--diagnose' && !settings.data.IWUDE_ADMIN_NAME) ||
    (!mode && !settings.data.IWUDE_ADMIN_PASSWORD)) {
  console.error(`Check the project URL, sb_secret_ key, administrator email, name and password. ${passwordRequirements}`)
  process.exit(1)
}

const env = settings.data
let responseInfo
const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
  realtime: nodeRealtime,
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: async (input, options) => {
    responseInfo = undefined
    const response = await fetch(input, options)
    responseInfo = {
      status: response.status,
      body: !response.ok ? await response.clone().json().catch(() => undefined) : undefined,
      requestId: response.headers.get('x-request-id') ?? response.headers.get('sb-request-id') ?? response.headers.get('cf-ray'),
    }
    return response
  } },
})

function report(stage, error, status) {
  const redact = (value) => {
    if (typeof value !== 'string') return undefined
    let safe = value
    for (const secret of [env.SUPABASE_SECRET_KEY, process.env.IWUDE_ADMIN_PASSWORD].filter(Boolean)) {
      for (const representation of [secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)]) {
        safe = safe.replaceAll(representation, '[redacted]')
      }
    }
    return safe
      .replace(/sb_(?:secret|publishable)_[\w-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted]')
      .replace(/(\b(?:authorization|apikey|access[_ ]token|refresh[_ ]token|confirmation[_ ]token|password|token_hash|token)\b["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|(?:Bearer\s+)?[^\s,;}]+)/gi, '$1[redacted]')
      .replace(/[\x00-\x1f\x7f]/g, ' ')
      .slice(0, 1500)
  }
  // Auth JS can wrap HTTP 500 as a retryable error and discard the JSON body.
  const body = responseInfo?.body
  console.error(stage, JSON.stringify({
    message: redact(body?.message ?? body?.msg ?? body?.error_description ?? error?.message),
    code: redact(body?.error_code ?? body?.code ?? error?.code),
    httpStatus: (responseInfo?.status ?? status ?? error?.status) || undefined,
    requestId: redact(responseInfo?.requestId),
    details: redact(body?.details ?? error?.details),
    hint: redact(body?.hint ?? error?.hint),
    causeCode: redact(error?.cause?.code ?? error?.originalError?.cause?.code),
  }))
}

async function status(stage) {
  const result = await client.rpc('provisioning_status', { p_email: env.IWUDE_ADMIN_EMAIL }).single()
  if (result.error) {
    report(stage, result.error, result.status)
    if (result.error.code === 'PGRST202') console.error('Apply 202612120003_provisioning.sql, then retry with --diagnose.')
    return null
  }
  return result.data
}

function describe(record) {
  console.log(JSON.stringify({
    authUserId: record.auth_id,
    emailConfirmed: record.confirmed,
    profileRole: record.profile_role,
    profileActive: record.profile_active,
    markerFromPriorBootstrap: record.prior_bootstrap,
    administratorExists: record.administrator_exists,
    triggersReady: record.triggers_ready,
  }))
}

function complete(record, id = record?.auth_id) {
  return Boolean(id && record?.auth_id === id && record.confirmed && record.profile_role === 'administrator' && record.profile_active)
}

async function run() {
  const before = await status('Read provisioning status failed')
  if (!before) return false
  if (mode === '--diagnose') { describe(before); return true }
  if (complete(before)) {
    console.log('This administrator is already provisioned and email-confirmed. Use the existing password or password recovery.')
    return true
  }
  if (before.administrator_exists || !before.triggers_ready || before.profile_role) {
    describe(before)
    console.error('Bootstrap is blocked. Check the existing profile and provisioning triggers.')
    return false
  }

  const metadata = {
    iwude_provision: { bootstrap: true, role: 'administrator', name: env.IWUDE_ADMIN_NAME, expected_email: env.IWUDE_ADMIN_EMAIL, attempt: randomUUID() },
  }
  let result
  if (before.auth_id) {
    if (mode !== '--resume-existing' || !before.prior_bootstrap || !before.confirmed) {
      describe(before)
      console.error('An Auth account already uses this email. Use --resume-existing only for a confirmed account marked by an earlier bootstrap. Otherwise inspect it in Supabase Authentication.')
      return false
    }
    result = await client.auth.admin.updateUserById(before.auth_id, { app_metadata: metadata })
  } else {
    if (mode === '--resume-existing') {
      console.error('No existing Auth account was found. Run bootstrap without --resume-existing.')
      return false
    }
    result = await client.auth.admin.createUser({
      email: env.IWUDE_ADMIN_EMAIL, password: env.IWUDE_ADMIN_PASSWORD,
      email_confirm: true, app_metadata: metadata,
    })
  }
  if (result.error) {
    const body = responseInfo?.body
    const policy = passwordPolicyError({
      code: body?.error_code ?? body?.code ?? result.error.code,
      message: body?.message ?? body?.msg ?? result.error.message,
    })
    if (policy) console.error(policy)
    report('Supabase Auth administrator provisioning failed', result.error)
  }
  const after = await status('Verify administrator profile and email confirmation failed')
  if (!after) return false
  if (complete(after, result.data?.user?.id ?? before.auth_id ?? after.auth_id)) {
    console.log(mode === '--resume-existing' ? 'Existing Auth account linked to the administrator profile. The password was preserved.' : 'Administrator profile and email confirmation verified.')
    return true
  }
  describe(after)
  console.error('Administrator provisioning is incomplete. Inspect the status above and correlate the Auth error with the Supabase Auth and Postgres logs.')
  return false
}

try {
  if (!await run()) process.exitCode = 1
} catch (error) {
  report('Bootstrap request failed', error)
  process.exitCode = 1
}
