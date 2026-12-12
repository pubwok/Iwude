import assert from 'node:assert/strict'
import test from 'node:test'

const key = 'sb_secret_bootstrap-test'
const password = 'test-password-123'
const id = '368062ab-8c4f-467c-9aec-0f58d64f5726'
const absent = { auth_id: null, confirmed: false, profile_role: null, profile_active: null, prior_bootstrap: false, administrator_exists: false, triggers_ready: true }
const orphan = { ...absent, auth_id: id, confirmed: true, prior_bootstrap: true }
const complete = { ...orphan, profile_role: 'administrator', profile_active: true, prior_bootstrap: false, administrator_exists: true }
let run = 0

async function bootstrap(mode, responses, submittedPassword = password) {
  const original = { argv: process.argv, fetch: globalThis.fetch, log: console.log, error: console.error, exitCode: process.exitCode }
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: 'https://bootstrap.test',
    SUPABASE_SECRET_KEY: key,
    IWUDE_ADMIN_EMAIL: 'bootstrap@example.com',
    IWUDE_ADMIN_NAME: 'Test Administrator',
    IWUDE_ADMIN_PASSWORD: submittedPassword,
  }
  const oldEnv = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]))
  const output = []
  let calls = 0
  process.argv = ['node', 'bootstrap-admin.mjs', ...mode]
  process.exitCode = undefined
  Object.assign(process.env, env)
  console.log = console.error = (...parts) => output.push(parts.join(' '))
  globalThis.fetch = async (input, options) => {
    const [method, path, body, status = 200] = responses[calls++] ?? []
    assert.equal(options.method, method)
    assert.equal(new URL(input).pathname, path)
    if (method === 'PUT' || path === '/auth/v1/admin/users') {
      const payload = JSON.parse(options.body)
      assert.equal(payload.app_metadata.iwude_provision.role, 'administrator')
      assert.equal(payload.app_metadata.iwude_provision.bootstrap, true)
      assert.equal(payload.password, method === 'PUT' ? undefined : submittedPassword)
    }
    return Response.json(body, { status, headers: { 'x-request-id': 'test-request' } })
  }
  try {
    await import(`../scripts/bootstrap-admin.mjs?scenario=${++run}`)
    assert.equal(calls, responses.length)
    return { exitCode: process.exitCode, output: output.join('\n') }
  } finally {
    process.argv = original.argv
    process.exitCode = original.exitCode
    globalThis.fetch = original.fetch
    console.log = original.log
    console.error = original.error
    for (const [name, value] of Object.entries(oldEnv)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

const lookup = (body) => ['POST', '/rest/v1/rpc/provisioning_status', body]

test('reports the existing Auth user without creating or promoting an account', async () => {
  const result = await bootstrap(['--diagnose'], [lookup(orphan)])
  assert.equal(result.exitCode, undefined)
  assert.match(result.output, /"markerFromPriorBootstrap":true/)
  const normal = await bootstrap([], [lookup(orphan)])
  assert.equal(normal.exitCode, 1)
  assert.match(normal.output, /--resume-existing/)
})

test('resumes a prior marked bootstrap and preserves credentials', async () => {
  const result = await bootstrap(['--resume-existing'], [
    lookup(orphan), ['PUT', `/auth/v1/admin/users/${id}`, { id }], lookup(complete),
  ])
  assert.equal(result.exitCode, undefined)
  assert.match(result.output, /password was preserved/)
})

test('reports stage, API error, status and request ID without credentials', async () => {
  const result = await bootstrap([], [
    lookup(absent), ['POST', '/auth/v1/admin/users', {
      error_code: 'unexpected_failure',
      msg: `Database error creating new user; password=${password}; apiKey=${key}; access_token=private-testing-token`,
    }, 500], lookup(absent),
  ])
  assert.equal(result.exitCode, 1)
  assert.match(result.output, /Database error creating new user/)
  assert.match(result.output, /unexpected_failure/)
  assert.match(result.output, /"httpStatus":500/)
  assert.match(result.output, /test-request/)
  assert.doesNotMatch(result.output, /test-password-123|sb_secret_bootstrap-test|private-testing-token/)
})

test('reports PostgreSQL details from a failing status lookup', async () => {
  const result = await bootstrap(['--diagnose'], [
    ['POST', '/rest/v1/rpc/provisioning_status', {
      code: '42501', message: 'permission denied for table users',
      details: 'Schema auth', hint: 'Check function ownership',
    }, 403],
  ])
  assert.equal(result.exitCode, 1)
  assert.match(result.output, /Read provisioning status failed/)
  assert.match(result.output, /42501/)
  assert.match(result.output, /"httpStatus":403/)
  assert.match(result.output, /Schema auth/)
  assert.match(result.output, /Check function ownership/)
})


test('submits a six-character administrator password and explains a stricter Auth policy', async () => {
  const shortPassword = 'abcdef'
  const accepted = await bootstrap([], [
    lookup(absent), ['POST', '/auth/v1/admin/users', { id }], lookup(complete),
  ], shortPassword)
  assert.equal(accepted.exitCode, undefined)
  assert.doesNotMatch(accepted.output, /abcdef/)
  const rejected = await bootstrap([], [
    lookup(absent), ['POST', '/auth/v1/admin/users', {
      error_code: 'weak_password', msg: 'Password should be at least 8 characters.',
    }, 422], lookup(absent),
  ], shortPassword)
  assert.equal(rejected.exitCode, 1)
  assert.match(rejected.output, /Supabase Auth requires at least 8 characters/)
  assert.doesNotMatch(rejected.output, /abcdef/)
})
