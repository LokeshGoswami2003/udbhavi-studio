import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createHash, randomUUID, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { disposable } from './disposable.ts'
import { database, migrate } from '../server/database.ts'
import { openPostgres } from '../server/postgres.ts'
import { buildApp } from '../server/app.ts'
import { sample } from '../shared/resume.ts'
import { newProject } from '../server/store.ts'

test('sign-in requires a secret and hosted mode refuses local delivery', async () => {
  const store = openPostgres('postgres://test@127.0.0.1:1/studio')
  try {
    process.env.PUBLIC_ORIGIN = 'http://studio.example.org'
    assert.throws(() => buildApp(store), /canonical HTTPS/)
    process.env.PUBLIC_ORIGIN = 'https://studio.example.org'
    delete process.env.BETTER_AUTH_SECRET
    assert.throws(() => buildApp(store), /BETTER_AUTH_SECRET/)
    process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')
    process.env.STUDIO_LOCAL_MAIL = 'true'
    assert.throws(() => buildApp(store), /loopback/)
  } finally {
    delete process.env.STUDIO_LOCAL_MAIL
    delete process.env.PUBLIC_ORIGIN
    await store.close()
  }
})

test('anonymous API, OTP expiry and replay, two devices, revocation, fresh deletion and OAuth state', async (t) => {
  const db = await disposable(true)
  const store = openPostgres(db.url)
  process.env.PUBLIC_ORIGIN = 'https://studio.example.org'
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')
  for (const provider of ['GOOGLE', 'GITHUB', 'LINKEDIN']) {
    process.env[provider + '_CLIENT_ID'] = 'fixture'
    process.env[provider + '_CLIENT_SECRET'] = 'fixture'
  }
  let code = ''
  const { app } = buildApp(store, false, undefined, async (_email, otp) => {
    code = otp
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await server[Symbol.asyncDispose]()
    await store.close()
    await db.drop()
  })
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api'
  const call = (
    path: string,
    body?: object,
    cookie = '',
    method = body ? 'POST' : 'GET',
    origin = process.env.PUBLIC_ORIGIN!,
  ) =>
    fetch(url + path, {
      headers: { origin, cookie, 'content-type': 'application/json' },
      method,
      redirect: 'manual',
      body: JSON.stringify(body),
    })
  const sql = store.pool
  for (const [path, method] of [
    ['/projects', 'POST'],
    ['/projects/' + randomUUID(), 'GET'],
    ['/preview', 'POST'],
    ['/draft', 'POST'],
    ['/account/export', 'GET'],
    ['/account/link', 'POST'],
    ['/account/signup', 'POST'],
    ['/account/login', 'POST'],
  ]) {
    assert.equal(
      (await call(path, method === 'GET' ? undefined : {}, 'studio=obsolete', method)).status,
      401,
    )
  }
  const landing = await call('/session')
  assert.equal((await landing.json()).account, null)
  assert.equal(landing.headers.get('set-cookie'), null)
  assert.equal((await sql.query('SELECT FROM studio.owners')).rowCount, 0)
  const email = 'member@example.org'
  const send = () => call('/auth/code', { email })
  const verify = (otp: string) => call('/auth/verify', { email, otp })
  const reset = async () => {
    await sql.query("UPDATE studio.limits SET expires=now()-interval '1 minute'")
  }
  assert.equal(
    (await call('/auth/code', { email }, '', 'POST', 'https://elsewhere.example')).status,
    403,
  )
  assert.equal((await call('/auth/sign-up/email', {})).status, 404)
  assert.equal((await send()).status, 200)
  assert.match(code, /^\d{6}$/)
  assert.equal((await send()).status, 429)
  const values = await sql.query('SELECT value FROM studio_verification')
  assert.ok(!values.rows[0].value.startsWith(code + ':'))
  await sql.query('UPDATE studio_verification SET "expiresAt"=now()')
  assert.equal((await verify(code)).status, 400)
  await reset()
  await send()
  for (let i = 0; i < 3; i++)
    assert.equal((await verify(code === '000000' ? '111111' : '000000')).status, 400)
  assert.equal((await verify(code)).status, 400)
  assert.equal((await sql.query('SELECT FROM studio_user')).rowCount, 0)
  await reset()
  await send()
  const pair = await Promise.all([verify(code), verify(code)])
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 400])
  const success = pair.find((r) => r.ok)!
  assert.deepEqual(await success.json(), { ok: true })
  const set = success.headers.getSetCookie()[0]
  assert.match(set, /^__Host-studio\.session=.*HttpOnly.*Secure.*SameSite=Lax/i)
  const first = set.split(';')[0]
  const open = async (cookie: string) => (await call('/session', undefined, cookie)).json()
  const original = await open(first)
  assert.equal(original.account.email, email)
  assert.equal(original.emailAvailable, true)
  assert.deepEqual(original.linked, [])
  assert.equal((await call('/account/link', { provider: 'github' }, first)).status, 200)
  assert.equal((await open(first + 'bad')).account, null)
  async function another() {
    await reset()
    assert.equal((await send()).status, 200)
    const response = await verify(code)
    assert.equal(response.status, 200)
    return response.headers.getSetCookie()[0].split(';')[0]
  }
  const second = await another()
  assert.deepEqual((await open(second)).projects, original.projects)
  assert.equal((await call('/account/logout', { everywhere: true }, first)).status, 200)
  for (const cookie of [first, second]) assert.equal((await open(cookie)).account, null)
  const third = await another()
  await sql.query(`UPDATE studio_session SET "createdAt"=now()-interval '6 minutes'`)
  assert.equal((await call('/account/export', undefined, third)).status, 403)
  assert.equal((await call('/account', { confirm: 'DELETE' }, third, 'DELETE')).status, 403)
  const fourth = await another()
  assert.equal((await call('/account', { confirm: 'DELETE' }, fourth, 'DELETE')).status, 200)
  assert.equal((await open(third)).account, null)
  assert.equal((await sql.query('SELECT FROM studio.owners')).rowCount, 0)
  for (const provider of ['google', 'github', 'linkedin']) {
    const response = await call('/auth/social', { provider, callbackURL: 'https://other.example/' })
    assert.equal(response.status, 200)
    const redirect = new URL((await response.json()).url)
    assert.equal(
      redirect.searchParams.get('redirect_uri'),
      process.env.PUBLIC_ORIGIN + '/api/auth/callback/' + provider,
    )
    const state = redirect.searchParams.get('state')
    assert.ok(state)
    const callback = await call(
      '/auth/callback/' + provider + '?error=access_denied&state=' + encodeURIComponent(state),
      undefined,
      response.headers.getSetCookie()[0].split(';')[0],
    )
    assert.equal(callback.status, 302)
    assert.equal(new URL(callback.headers.get('location')!).origin, process.env.PUBLIC_ORIGIN)
    assert.ok(!callback.headers.getSetCookie().some((c) => c.includes('studio.session=')))
  }
  // Keep the entire authorization code exchange offline, including the
  // private email lookup. Only requests to this test's loopback app pass through.
  const githubProfile = { id: 1234, email: 'private@example.org' }
  const linkedin = {
    sub: 'linkedin-1',
    name: 'Alex',
    email: 'private@example.org',
    email_verified: true,
  }
  const native = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = new URL(input instanceof Request ? input.url : input.toString())
    if (target.origin === new URL(url).origin) return native(input, init)
    switch (target.origin + target.pathname) {
      case 'https://www.linkedin.com/oauth/v2/accessToken':
        return Response.json({ access_token: 'fixture', token_type: 'bearer', refresh_token: 'fixture' })
      case 'https://api.linkedin.com/v2/userinfo':
        return Response.json(linkedin)
      case 'https://github.com/login/oauth/access_token':
        return Response.json({ access_token: 'fixture', token_type: 'bearer', scope: 'user:email' })
      case 'https://api.github.com/user':
        return Response.json({
          id: githubProfile.id,
          login: 'fictional',
          name: 'Alex',
          email: null,
          avatar_url: null,
        })
      case 'https://api.github.com/user/emails':
        return Response.json([{ email: githubProfile.email, verified: true, primary: true }])
      default:
        throw new Error('Unexpected OAuth request')
    }
  })
  await reset()
  const start = await call('/auth/social', { provider: 'github' })
  const state = new URL((await start.json()).url).searchParams.get('state')
  assert.ok(state)
  const returned = await call(
    '/auth/callback/github?code=fixture&state=' + encodeURIComponent(state),
    undefined,
    start.headers.getSetCookie()[0].split(';')[0],
  )
  const issued = returned.headers.getSetCookie().find((c) => c.startsWith('__Host-studio.session='))
  assert.ok(issued)
  assert.equal((await open(issued.split(';')[0])).account.email, 'private@example.org')
  assert.equal(
    (
      await sql.query(
        'SELECT FROM studio_account WHERE "accessToken" IS NULL AND "refreshToken" IS NULL AND "idToken" IS NULL',
      )
    ).rowCount,
    1,
  )
  code = ''
  assert.equal((await call('/auth/code', { email: 'private@example.org' })).status, 200)
  assert.match(code, /^\d{6}$/)
  const byCode = await call('/auth/verify', { email: 'Private@example.org', otp: code })
  assert.equal(byCode.status, 200)
  const otpSession = byCode.headers.getSetCookie()[0].split(';')[0]

  const github = issued.split(';')[0]
  const workspace = await open(github)
  assert.deepEqual(workspace.linked, ['github'])
  assert.equal(workspace.emailAvailable, true)
  assert.deepEqual(await open(otpSession), workspace)
  assert.equal((await call('/account/link', { provider: 'github' }, github)).status, 409)
  assert.equal(
    (await call('/account/link', { provider: 'linkedin' }, github, 'POST', 'https://other.example'))
      .status,
    403,
  )
  assert.equal((await call('/auth/link-social', { provider: 'linkedin' }, github)).status, 404)

  async function begin(cookie = '', provider = 'linkedin') {
    await reset()
    const response = await call(
      cookie ? '/account/link' : '/auth/social',
      {
        provider,
        callbackURL: 'https://other.example/',
      },
      cookie,
    )
    assert.equal(response.status, 200)
    const url = new URL((await response.json()).url)
    const state = url.searchParams.get('state')
    assert.ok(state)
    const cookies = [cookie, ...response.headers.getSetCookie().map((c) => c.split(';')[0])]
      .filter(Boolean)
      .join('; ')
    return () =>
      call(
        '/auth/callback/' + provider + '?code=fixture&state=' + encodeURIComponent(state),
        undefined,
        cookies,
      )
  }
  async function expectFailure(callback: () => Promise<Response>, reason: string) {
    const result = await callback()
    assert.equal(result.status, 302)
    const redirect = new URL(result.headers.get('location')!)
    assert.equal(redirect.origin, process.env.PUBLIC_ORIGIN)
    assert.equal(redirect.searchParams.get('error'), reason)
    assert.ok(!result.headers.getSetCookie().some((c) => c.includes('studio.session=')))
    assert.equal((await sql.query('SELECT FROM studio_account')).rowCount, 1)
  }
  await sql.query('UPDATE studio_user SET "emailVerified"=false')
  await expectFailure(await begin(), 'account_not_linked')
  await sql.query('UPDATE studio_user SET "emailVerified"=true')
  linkedin.email = 'different@example.org'
  await expectFailure(await begin(github), 'email_does_not_match')
  linkedin.email = 'private@example.org'
  linkedin.email_verified = false
  await expectFailure(await begin(), 'account_not_linked')
  await expectFailure(await begin(github), 'unable_to_link_account')
  linkedin.email_verified = true

  const revoked = await begin(github)
  assert.equal((await call('/account/logout', {}, github)).status, 200)
  await expectFailure(revoked, 'unable_to_link_account')
  const again = await call('/auth/social', { provider: 'github' })
  const loginState = new URL((await again.json()).url).searchParams.get('state')!
  const login = await call(
    '/auth/callback/github?code=fixture&state=' + encodeURIComponent(loginState),
    undefined,
    again.headers.getSetCookie()[0].split(';')[0],
  )
  const current = login.headers
    .getSetCookie()
    .find((c) => c.startsWith('__Host-studio.session='))!
    .split(';')[0]
  const connect = await begin(current)
  const linked = await connect()
  assert.equal(linked.headers.get('location'), process.env.PUBLIC_ORIGIN + '/?linked=linkedin')
  assert.deepEqual((await open(current)).linked, ['github', 'linkedin'])
  assert.notEqual((await connect()).headers.get('location'), linked.headers.get('location'))
  const signin = await (await begin())()
  const alt = signin.headers
    .getSetCookie()
    .find((c) => c.startsWith('__Host-studio.session='))!
    .split(';')[0]
  const same = await open(alt)
  assert.deepEqual(same.projects, workspace.projects)
  assert.deepEqual(same.account, workspace.account)
  assert.equal((await sql.query('SELECT FROM studio_user')).rowCount, 1)
  assert.equal((await sql.query('SELECT FROM studio.owners')).rowCount, 1)
  assert.equal(
    (
      await sql.query(
        'SELECT FROM studio_account WHERE "accessToken" IS NULL AND "refreshToken" IS NULL AND "idToken" IS NULL',
      )
    ).rowCount,
    2,
  )
  await sql.query(`UPDATE studio_session SET "createdAt"=now()-interval '6 minutes'`)
  assert.equal((await call('/account/link', { provider: 'google' }, alt)).status, 403)

  // A different member starts with email, then signs in directly with two providers.
  const initial = await another()
  const emailWorkspace = await open(initial)
  assert.notDeepEqual(emailWorkspace.projects, workspace.projects)
  assert.deepEqual(emailWorkspace.linked, [])
  async function automatic(provider: string) {
    const callback = await begin('', provider)
    const response = await callback()
    const session = response.headers.getSetCookie().find((c) => c.startsWith('__Host-studio.session='))
    assert.ok(session)
    return open(session.split(';')[0])
  }
  linkedin.email = email.toUpperCase()
  linkedin.sub = 'linkedin-2'
  const fromLinkedin = await automatic('linkedin')
  assert.deepEqual(fromLinkedin, { ...emailWorkspace, linked: ['linkedin'] })
  githubProfile.id = 2345
  githubProfile.email = email
  const fromGithub = await automatic('github')
  assert.deepEqual(fromGithub, { ...emailWorkspace, linked: ['github', 'linkedin'] })
  assert.deepEqual(await open(initial), fromGithub)
  assert.deepEqual(await automatic('github'), fromGithub)
  assert.deepEqual(await open(await another()), fromGithub)
  assert.equal((await sql.query('SELECT FROM studio_user')).rowCount, 2)
  assert.equal((await sql.query('SELECT FROM studio.owners')).rowCount, 2)
  assert.equal((await sql.query('SELECT FROM studio_account')).rowCount, 4)
  assert.equal(
    (
      await sql.query(
        'SELECT FROM studio_account WHERE "accessToken" IS NOT NULL OR "refreshToken" IS NOT NULL OR "idToken" IS NOT NULL',
      )
    ).rowCount,
    0,
  )
  // An existing provider identity cannot be moved to another workspace by changing its email.
  linkedin.email = 'private@example.org'
  assert.deepEqual(await automatic('linkedin'), fromGithub)
  assert.deepEqual((await open(alt)).projects, workspace.projects)
})

test('migration preserves legacy work without assigning it to a new login', async (t) => {
  const db = await disposable(false, false)
  const pool = database(db.url)
  t.after(async () => {
    await pool.end()
    await db.drop()
  })
  await pool.query(
    'CREATE SCHEMA studio;CREATE TABLE studio.migrations(name text PRIMARY KEY,checksum text NOT NULL)',
  )
  for (const name of ['001-studio.sql', '002-isolation.sql', '003-attempts.sql']) {
    const sql = (await readFile(new URL('../server/' + name, import.meta.url), 'utf8')).replaceAll(
      '\r\n',
      '\n',
    )
    await pool.query(sql)
    await pool.query('INSERT INTO studio.migrations VALUES($1,$2)', [
      name,
      createHash('sha256').update(sql).digest('hex'),
    ])
  }
  const id = randomUUID(),
    p = newProject('Legacy', sample)
  await pool.query("INSERT INTO studio.owners(id,kind) VALUES($1,'member')", [id])
  await pool.query("INSERT INTO studio.owners(id,kind,expires) VALUES($1,'guest',now())", [randomUUID()])
  await pool.query('INSERT INTO studio.projects(id,owner,title,body) VALUES($1,$2,$3,$4)', [
    p.id,
    id,
    p.title,
    p,
  ])
  await migrate(db.url)
  await migrate(db.url)
  assert.equal((await pool.query("SELECT FROM studio.owners WHERE status='active'")).rowCount, 0)
  assert.equal((await pool.query('SELECT FROM studio.projects WHERE owner=$1', [id])).rowCount, 1)
  await assert.rejects(pool.query('INSERT INTO studio.owners(id) VALUES($1)', [randomUUID()]), {
    code: '23514',
  })
})
