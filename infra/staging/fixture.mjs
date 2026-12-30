// Never load .env here. The runner sends the newly created project URL
// through stdin. No connection string, code or session may enter the logs.
import { database, migrate } from '../../server/database.ts'
import { grantAccess } from '../../server/grants.ts'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
async function setup(connection) {
  const url = new URL(connection)
  assert.match(url.hostname, /^ep-[a-z0-9-]+\.(?:c-\d+\.)?ap-southeast-1\.aws\.neon\.tech$/)
  assert.equal(url.pathname, '/neondb')
  const pool = database(connection, true)
  const roles = {}
  try {
    const existing = await pool.query(
      "SELECT FROM pg_namespace WHERE nspname='studio' UNION ALL SELECT FROM pg_tables WHERE schemaname='public'",
    )
    assert.equal(existing.rowCount, 0)
    await migrate(connection)
    for (const role of ['api', 'cleanup', 'preview']) {
      const password = randomBytes(32).toString('hex')
      await pool.query('CREATE ROLE studio_' + role + " LOGIN PASSWORD '" + password + "'")
      const pooled = new URL(url)
      pooled.hostname = pooled.hostname.replace('.', '-pooler.')
      pooled.username = 'studio_' + role
      pooled.password = password
      roles[role] = pooled.href
    }
    await grantAccess(connection, 'studio_api', 'studio_cleanup', 'studio_preview')
    return roles
  } finally {
    await pool.end()
  }
}
async function login({ api, origin, auth }) {
  process.env.PUBLIC_ORIGIN = origin
  process.env.BETTER_AUTH_SECRET = auth
  const { buildApp } = await import('../../server/app.ts')
  const { openPostgres } = await import('../../server/postgres.ts')
  const store = openPostgres(api)
  let otp
  const { app } = buildApp(store, false, undefined, async (_to, code) => {
    otp = code
  })
  const server = app.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    async function post(path, body) {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/auth/' + path, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      assert.equal(response.status, 200)
      return response
    }
    const email = 'synthetic-' + randomBytes(6).toString('hex') + '@example.org'
    await post('code', { email })
    const res = await post('verify', { email, otp })
    const cookie = res.headers.getSetCookie()[0].split(';')[0]
    assert.ok(cookie.startsWith('__Host-studio.session='))
    return { cookie }
  } finally {
    await server[Symbol.asyncDispose]()
    await store.close()
  }
}
try {
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  const payload = JSON.parse(raw)
  const result = process.argv[2] === 'init' ? await setup(payload.url) : await login(payload)
  process.stdout.write(JSON.stringify(result))
} catch (e) {
  console.error(
    'Fixture failed',
    e.name,
    /^[0-9A-Z_]{3,32}$/.test(e.code) ? e.code : '',
    e.stack?.match(/fixture.mjs:(\d+)/)?.[1],
  )
  process.exitCode = 1
}
