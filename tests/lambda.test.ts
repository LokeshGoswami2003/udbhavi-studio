import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { Writable } from 'node:stream'
import { gateway, type GatewayEvent, type Metadata } from '../server/gateway.ts'
import { buildApp } from '../server/app.ts'
import { openPostgres } from '../server/postgres.ts'
import { disposable } from './disposable.ts'
import { sample } from '../shared/resume.ts'
import { chatStream } from '../shared/chat.ts'
import { sendChat } from '../client/io.ts'

const origin = 'https://studio.example.org'
const key = randomBytes(32).toString('hex')
const headers = {
  'X-Studio-Origin': key,
  'CloudFront-Viewer-Address': '[2001:db8::1]:443',
  Origin: origin,
  'Content-Type': 'application/json',
  'X-Forwarded-For': '203.0.113.1',
}
function gate() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { resolve, promise }
}
type Gateway = ReturnType<typeof gateway>
async function call(server: Gateway, event: GatewayEvent, onChunk?: (s: string) => void) {
  let meta!: Metadata
  const chunks: Buffer[] = []
  await server.invoke(event, (m) => {
    meta = m
    return new Writable({
      write(chunk, _encoding, next) {
        chunks.push(chunk)
        if (chunk.length) onChunk?.(chunk.toString())
        next()
      },
    })
  })
  assert.equal(meta.headers['cache-control'], 'no-store')
  const body = Buffer.concat(chunks)
  return { ...meta, body, json: () => JSON.parse(body.toString()) }
}

test(
  'REST proxy verifies origin, preserves query values, separate cookies, and exposes first chunk before EOF',
  { timeout: 10000 },
  async (t) => {
    const first = gate()
    let calls = 0
    const server = gateway(
      (req, res) => {
        calls++
        assert.equal(req.headers.host, 'studio.example.org')
        assert.equal(req.headers['x-forwarded-for'], '2001:db8::1')
        assert.equal(req.headers['x-studio-origin'], undefined)
        assert.equal(req.url, '/api/auth/callback/google?code=a%2Bb&scope=p&scope=q')
        res.setHeader('Set-Cookie', ['a=1; Secure', 'b=2; Secure'])
        res.write('first')
        first.promise.then(() => res.end('second'))
      },
      'api',
      origin,
      key,
    )
    t.after(() => server.close())
    const event = {
      path: '/api/auth/callback/google',
      httpMethod: 'GET',
      headers,
      queryStringParameters: { code: 'a+b', scope: 'q' },
      multiValueQueryStringParameters: { scope: ['p', 'q'] },
    }
    assert.equal((await call(server, { ...event, headers: {} })).statusCode, 403)
    assert.equal(
      (await call(server, { ...event, headers: { ...headers, 'X-Studio-Origin': 'x'.repeat(64) } }))
        .statusCode,
      403,
    )
    assert.equal(
      (
        await call(server, {
          ...event,
          httpMethod: 'POST',
          headers: { ...headers, Origin: 'https://elsewhere.example' },
        })
      ).statusCode,
      403,
    )
    assert.equal(
      (await call(server, { ...event, path: '/api/preview', httpMethod: 'POST' })).statusCode,
      404,
    )
    const result = await call(server, event, () => first.resolve())
    assert.equal(calls, 1)
    assert.deepEqual(result.cookies, ['a=1; Secure', 'b=2; Secure'])
    assert.equal(result.body.toString(), 'firstsecond')
  },
)

test('gateway rejects ambiguous credentials and oversized bodies before forwarding, and preserves a bodyless redirect', async (t) => {
  let calls = 0
  const server = gateway(
    (_req, res) => {
      calls++
      res.writeHead(302, { Location: origin + '/', 'Set-Cookie': ['a=; Max-Age=0', 'b=2; Secure'] })
      res.end()
    },
    'api',
    origin,
    key,
  )
  t.after(() => server.close())
  const event = { path: '/api/auth/callback/github', httpMethod: 'GET', headers }
  assert.equal(
    (
      await call(server, {
        ...event,
        multiValueHeaders: { 'x-studio-origin': [key, key] },
      })
    ).statusCode,
    403,
  )
  assert.equal(
    (
      await call(server, {
        ...event,
        httpMethod: 'POST',
        body: 'x'.repeat(384 * 1024 + 1),
      })
    ).statusCode,
    413,
  )
  const redirect = await call(server, event)
  assert.equal(calls, 1)
  assert.equal(redirect.statusCode, 302)
  assert.equal(redirect.headers.location, origin + '/')
  assert.deepEqual(redirect.cookies, ['a=; Max-Age=0', 'b=2; Secure'])
  assert.equal(redirect.body.length, 0)
})

test('Stop uses a separate request after the browser aborts the chat stream', async (t) => {
  const controller = new AbortController()
  const ids = { thread: randomUUID(), turnId: randomUUID() }
  const path = '/projects/' + randomUUID()
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(url)
    if (requests.length === 1) {
      controller.abort()
      throw controller.signal.reason
    }
    assert.equal(init.method, 'POST')
    assert.equal(init.signal?.aborted, false)
    assert.deepEqual(JSON.parse(String(init.body)), ids)
    return Response.json({ ok: true })
  })
  await assert.rejects(
    sendChat(path, { ...ids, text: 'Edit my summary' }, { signal: controller.signal }),
    { name: 'AbortError' },
  )
  assert.deepEqual(requests, ['/api' + path, '/api' + path + '/stop'])
})

test(
  'independent warm and cold handlers share sessions, authorize a binary preview, and stop a running model across workers',
  { timeout: 45000 },
  async (t) => {
    Object.assign(process.env, {
      AWS_LAMBDA_FUNCTION_NAME: 'test',
      PUBLIC_ORIGIN: origin,
      BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
      ENABLE_BEDROCK: 'true',
      AI_PRICE_REVISION: 'mock',
      AI_ATTEMPT_MICROS: '1',
      AI_DAILY_MICROS: '50',
    })
    const db = await disposable(true)
    const stores = [db.url, db.url, db.previewUrl!].map(openPostgres)
    let otp = ''
    const started = gate()
    let attempts = 0
    const servers = stores.map((store, i) => {
      const preview = i === 2
      const { app } = buildApp(
        store,
        false,
        async ({ signal }) => {
          attempts++
          started.resolve()
          await new Promise<void>((resolve) =>
            signal!.addEventListener('abort', () => resolve(), { once: true }),
          )
          return JSON.stringify({ text: 'Too late', edits: [] })
        },
        preview
          ? undefined
          : async (_email, code) => {
              otp = code
            },
        preview,
      )
      return gateway(app, preview ? 'preview' : 'api', origin, key)
    })
    t.after(async () => {
      await Promise.all(servers.map((s) => s.close()))
      await Promise.all(stores.map((s) => s.close()))
      await db.drop()
    })
    const [a, b, preview] = servers
    let cookie = ''
    function request(path: string, body?: object) {
      return {
        path: '/api/' + path,
        httpMethod: body ? 'POST' : 'GET',
        headers: { ...headers, Cookie: cookie, Accept: chatStream },
        isBase64Encoded: true,
        body: body ? Buffer.from(JSON.stringify(body)).toString('base64') : null,
      }
    }
    assert.equal((await call(a, request('session'))).json().account, null)
    assert.equal((await call(preview, request('preview', sample))).statusCode, 401)
    const email = 'qa@example.org'
    assert.equal((await call(a, request('auth/code', { email }))).statusCode, 200)
    const verified = await call(b, request('auth/verify', { email, otp }))
    assert.equal(verified.statusCode, 200)
    assert.match(verified.cookies![0], /^__Host-studio.session=.*Secure/)
    cookie = verified.cookies![0].split(';')[0]
    const { projects } = (await call(a, request('session'))).json()
    const path = 'projects/' + projects[0].id
    const original = (await call(b, request(path))).json()
    const pdf = await call(preview, request('preview', sample))
    assert.equal(pdf.statusCode, 200)
    assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-')
    assert.ok(JSON.parse(decodeURIComponent(pdf.headers['x-studio-layout'])).pages > 0)
    assert.equal((await call(preview, request(path))).statusCode, 404)
    await assert.rejects(stores[2].pool.query('SELECT * FROM studio.projects'), { code: '42501' })
    await assert.rejects(stores[2].pool.query('SELECT * FROM studio_verification'), { code: '42501' })
    await assert.rejects(stores[2].pool.query('DELETE FROM studio_session'), { code: '42501' })
    await assert.rejects(stores[2].clean(), { code: '42501' })
    const ids = { thread: original.threads[0].id, turnId: randomUUID() }
    const chat = {
      ...ids,
      type: 'chat',
      ai: true,
      direct: true,
      version: original.version,
      rowRevision: original.rowRevision,
      text: 'Please suggest improvements to my summary.',
    }
    const pending = call(a, request(path, chat))
    await Promise.race([started.promise, pending])
    assert.equal(attempts, 1)
    assert.equal((await call(b, request(path + '/stop', ids))).statusCode, 200)
    const result = await pending
    assert.match(result.body.toString(), /interrupted/)
    const attemptsAfterStop = await stores[1].pool.query(
      'SELECT refunded, outcome FROM studio.reservations',
    )
    assert.deepEqual(attemptsAfterStop.rows, [{ refunded: true, outcome: 'cancelled' }])
    assert.deepEqual((await call(b, request(path))).json(), original)
    assert.equal((await call(a, request(path, chat))).statusCode, 409)
    const early = { ...ids, turnId: randomUUID() }
    assert.equal((await call(a, request(path + '/stop', early))).statusCode, 200)
    assert.equal((await call(b, request(path, { ...chat, ...early }))).statusCode, 409)
    assert.equal(attempts, 1)
    assert.equal((await call(b, request('account/logout', {}))).statusCode, 200)
    assert.equal((await call(preview, request('preview', sample))).statusCode, 401)
  },
)

test('social sign-in crosses Lambda workers, keeps one workspace and rejects expired sessions', async (t) => {
  const providers = ['google', 'github', 'linkedin']
  const env = { ...process.env }
  t.after(() => {
    process.env = env
  })
  Object.assign(process.env, {
    AWS_LAMBDA_FUNCTION_NAME: 'test',
    PUBLIC_ORIGIN: origin,
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
    STUDIO_LOCAL_MAIL: 'false',
    ENABLE_BEDROCK: 'false',
  })
  delete process.env.SES_FROM
  delete process.env.SES_REGION
  for (const provider of providers) {
    process.env[provider.toUpperCase() + '_CLIENT_ID'] = provider + '-fixture'
    process.env[provider.toUpperCase() + '_CLIENT_SECRET'] = 'fixture'
  }

  const db = await disposable(true)
  const stores = [openPostgres(db.url), openPostgres(db.url)]
  const workers = stores.map((store) => gateway(buildApp(store).app, 'api', origin, key))
  t.after(async () => {
    await Promise.all(workers.map((w) => w.close()))
    await Promise.all(stores.map((store) => store.close()))
    await db.drop()
  })
  const [a, b] = workers
  const email = 'private@example.org'
  const profile = { name: 'Alex', email, email_verified: true }
  // Give the Google fixture its own ephemeral signing key and public key endpoint.
  const { generateKeyPairSync, sign } = await import('node:crypto')
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const now = Math.floor(Date.now() / 1000)
  const data = [
    { alg: 'RS256', kid: 'fixture' },
    {
      ...profile,
      iss: 'https://accounts.google.com',
      aud: 'google-fixture',
      sub: 'google-1',
      iat: now,
      exp: now + 300,
    },
  ]
    .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.')
  const idToken = data + '.' + sign('sha256', Buffer.from(data), privateKey).toString('base64url')
  const token = { access_token: 'fixture', token_type: 'bearer' }
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input.toString())
    switch (url.origin + url.pathname) {
      case 'https://oauth2.googleapis.com/token':
        return Response.json({ ...token, id_token: idToken })
      case 'https://www.googleapis.com/oauth2/v3/certs':
        return Response.json({
          keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'fixture', alg: 'RS256' }],
        })
      case 'https://github.com/login/oauth/access_token':
      case 'https://www.linkedin.com/oauth/v2/accessToken':
        return Response.json(token)
      case 'https://api.github.com/user':
        return Response.json({ id: 1234, login: 'fixture', name: 'Alex', email: null })
      case 'https://api.github.com/user/emails':
        return Response.json([{ email, verified: true, primary: true }])
      case 'https://api.linkedin.com/v2/userinfo':
        return Response.json({ ...profile, sub: 'linkedin-1' })
      default:
        throw new Error('Unexpected OAuth request')
    }
  })
  const session = async (cookie = '') =>
    (
      await call(a, {
        httpMethod: 'GET',
        path: '/api/session',
        headers: { ...headers, Cookie: cookie },
      })
    ).json()
  assert.deepEqual((await session()).auth, { providers, email: false, localMail: false })
  const sessions: string[] = []
  for (const provider of providers) {
    const start = await call(a, {
      path: '/api/auth/social',
      httpMethod: 'POST',
      headers,
      body: JSON.stringify({ provider, callbackURL: 'https://other.example/' }),
    })
    assert.equal(start.statusCode, 200)
    const params = new URL(start.json().url).searchParams
    const path = '/api/auth/callback/' + provider
    assert.equal(params.get('redirect_uri'), origin + path)
    assert.equal(params.get('client_id'), provider + '-fixture')
    const state = params.get('state')
    assert.ok(state)
    const callback = {
      path,
      httpMethod: 'GET',
      headers: {
        'X-Studio-Origin': key,
        'CloudFront-Viewer-Address': headers['CloudFront-Viewer-Address'],
        'Sec-Fetch-Site': 'cross-site',
        Cookie: start.cookies!.map((c) => c.split(';')[0]).join('; '),
      },
      queryStringParameters: { code: 'fixture', state },
    }
    const returned = await call(b, callback)
    assert.equal(returned.statusCode, 302)
    assert.equal(returned.headers.location, origin + '/')
    const issued = returned.cookies?.find((c) => c.startsWith('__Host-studio.session='))
    assert.ok(issued)
    assert.match(issued, /HttpOnly.*Secure.*SameSite=Lax/i)
    const cookie = issued.split(';')[0]
    const workspace = await session(cookie)
    assert.equal(workspace.account.email, email)
    assert.equal(workspace.emailAvailable, false)
    if (sessions.length) assert.deepEqual(workspace.projects, (await session(sessions[0])).projects)
    sessions.push(cookie)
    const replay = await call(a, callback)
    assert.ok(!replay.cookies?.some((c) => c.startsWith('__Host-studio.session=')))
  }
  assert.deepEqual((await session(sessions[0])).linked.sort(), [...providers].sort())
  const sql = stores[0].pool
  assert.equal((await sql.query('SELECT FROM studio.owners')).rowCount, 1)
  assert.equal(
    (
      await sql.query(
        'SELECT FROM studio_account WHERE "accessToken" IS NULL AND "refreshToken" IS NULL AND "idToken" IS NULL',
      )
    ).rowCount,
    3,
  )
  await sql.query('UPDATE studio_session SET "expiresAt"=now()')
  for (const cookie of sessions) assert.equal((await session(cookie)).account, null)
})

test('private email sign-in uses SES only for the test inbox and works across API workers', async (t) => {
  const { SESv2Client, SendEmailCommand } = await import('@aws-sdk/client-sesv2')
  const email = 'operator@example.org'
  const env = { ...process.env }
  t.after(() => {
    process.env = env
  })
  Object.assign(process.env, {
    AWS_LAMBDA_FUNCTION_NAME: 'test',
    PUBLIC_ORIGIN: origin,
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
    ENABLE_BEDROCK: 'false',
    STUDIO_LOCAL_MAIL: 'false',
    SES_REGION: 'ap-southeast-1',
    SES_FROM: email,
    STUDIO_OTP_RECIPIENT: email,
    AUTH_DAILY_EMAILS: '3',
    GITHUB_CLIENT_ID: 'fixture',
    GITHUB_CLIENT_SECRET: 'fixture',
  })
  const db = await disposable(true)
  const stores = [openPostgres(db.url), openPostgres(db.url)]
  const workers = stores.map((store) => gateway(buildApp(store).app, 'api', origin, key))
  t.after(async () => {
    await Promise.all(workers.map((w) => w.close()))
    await Promise.all(stores.map((store) => store.close()))
    await db.drop()
  })
  const [a, b] = workers
  const sql = stores[0].pool
  const outbox: string[] = []
  let failed = false
  t.mock.method(
    SESv2Client.prototype,
    'send',
    async (command: InstanceType<typeof SendEmailCommand>) => {
      assert.ok(command instanceof SendEmailCommand)
      assert.equal(command.input.FromEmailAddress, email)
      assert.deepEqual(command.input.Destination, { ToAddresses: [email] })
      const message = command.input.Content?.Simple?.Body?.Text?.Data ?? ''
      const code = message.match(/\b\d{6}\b/)?.[0]
      assert.ok(code)
      if (failed) throw new Error('SES diagnostic that must stay private')
      outbox.push(code)
      return { MessageId: 'fixture' }
    },
  )
  const post = (server: Gateway, action: string, body: object) =>
    call(server, {
      httpMethod: 'POST',
      path: '/api/auth/' + action,
      headers,
      body: JSON.stringify(body),
    })
  const session = (cookie = '') =>
    call(a, {
      httpMethod: 'GET',
      path: '/api/session',
      headers: { ...headers, Cookie: cookie },
    })
  const resetMinute = () =>
    sql.query("UPDATE studio.limits SET expires=now() WHERE expires < now()+interval '2 minutes'")
  const landing = await session()
  assert.equal(landing.json().auth.restrictedEmail, true)
  assert.ok(landing.json().auth.providers.includes('github'))
  assert.ok(!landing.body.toString().includes(email))
  assert.equal((await post(a, 'code', { email: 'other@example.org' })).statusCode, 403)
  assert.equal((await post(b, 'verify', { email: 'other@example.org', otp: '111111' })).statusCode, 403)
  assert.equal((await sql.query('SELECT FROM studio_verification')).rowCount, 0)
  assert.equal(outbox.length, 0)
  const sent = await post(a, 'code', { email: email.toUpperCase() })
  assert.equal(sent.statusCode, 200)
  assert.deepEqual(sent.json(), { ok: true })
  assert.equal(outbox.length, 1)
  assert.equal((await post(b, 'code', { email })).statusCode, 429)
  await resetMinute()
  assert.equal((await post(b, 'code', { email })).statusCode, 200)
  assert.equal(outbox.length, 2)
  if (outbox[0] !== outbox[1])
    assert.equal((await post(a, 'verify', { email, otp: outbox[0] })).statusCode, 400)
  const login = await post(a, 'verify', { email, otp: outbox[1] })
  assert.equal(login.statusCode, 200)
  assert.deepEqual(login.json(), { ok: true })
  const cookie = login.cookies?.find((c) => c.startsWith('__Host-studio.session='))
  assert.ok(cookie && cookie.includes('Secure') && cookie.includes('HttpOnly'))
  assert.equal((await session(cookie.split(';')[0])).json().account.email, email)
  assert.equal((await post(b, 'verify', { email, otp: outbox[1] })).statusCode, 400)
  await resetMinute()
  failed = true
  const rejected = await post(b, 'code', { email })
  assert.equal(rejected.statusCode, 503)
  assert.deepEqual(rejected.json(), {
    error: 'We couldn’t send the code. Please try again in a minute.',
  })
  assert.equal((await sql.query('SELECT FROM studio_verification')).rowCount, 0)
  await resetMinute()
  const limit = await post(a, 'code', { email })
  assert.equal(limit.statusCode, 429)
  assert.match(limit.json().error, /Daily email limit/)
  assert.ok(limit.json().resetAt > Date.now())
  assert.equal(outbox.length, 2)
})

test('public email codes and sessions stay on the site that requested them', async (t) => {
  const { SESv2Client } = await import('@aws-sdk/client-sesv2')
  const env = { ...process.env }
  t.after(() => {
    process.env = env
  })
  const email = 'reader@example.org'
  const outbox = new Map<string, string>()
  t.mock.method(
    SESv2Client.prototype,
    'send',
    async (command: import('@aws-sdk/client-sesv2').SendEmailCommand) => {
      const input = command.input
      const sender = input.FromEmailAddress!
      const site = sender === 'login@udbhavi.in' ? 'udbhavi.in' : 'stage.udbhavi.in'
      assert.deepEqual(input.Destination?.ToAddresses, [email])
      assert.ok(input.Content?.Simple?.Subject?.Data?.includes('(' + site + ')'))
      const body = input.Content?.Simple?.Body?.Text?.Data ?? ''
      assert.ok(body.includes('(' + site + ')'))
      outbox.set(sender, body.match(/\b\d{6}\b/)![0])
      return { MessageId: 'fixture' }
    },
  )
  async function setup(host: string, sender: string) {
    const url = 'https://' + host
    const db = await disposable(true)
    const store = openPostgres(db.url)
    delete process.env.STUDIO_OTP_RECIPIENT
    for (const provider of ['GOOGLE', 'GITHUB', 'LINKEDIN']) {
      delete process.env[provider + '_CLIENT_ID']
      delete process.env[provider + '_CLIENT_SECRET']
    }
    Object.assign(process.env, {
      PUBLIC_ORIGIN: url,
      BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
      ENABLE_BEDROCK: 'false',
      STUDIO_LOCAL_MAIL: 'false',
      SES_REGION: 'ap-southeast-1',
      SES_FROM: sender,
    })
    const worker = gateway(buildApp(store).app, 'api', url, key)
    t.after(async () => {
      await worker.close()
      await store.close()
      await db.drop()
    })
    const session = (cookie = '') =>
      call(worker, {
        httpMethod: 'GET',
        path: '/api/session',
        headers: { ...headers, Origin: url, Cookie: cookie },
      })
    const post = (action: string, body: object, from = url) =>
      call(worker, {
        httpMethod: 'POST',
        path: '/api/auth/' + action,
        headers: { ...headers, Origin: from },
        body: JSON.stringify(body),
      })
    assert.deepEqual((await session()).json().auth, { email: true, localMail: false, providers: [] })
    return { session, post, sender, url }
  }
  const prod = await setup('udbhavi.in', 'login@udbhavi.in')
  const stage = await setup('stage.udbhavi.in', 'stage-login@udbhavi.in')
  for (const [site, other] of [
    [prod, stage],
    [stage, prod],
  ] as const) {
    assert.equal((await site.post('code', { email }, other.url)).statusCode, 403)
    assert.equal((await site.post('code', { email })).statusCode, 200)
    const otp = outbox.get(site.sender)
    assert.ok(otp)
    assert.equal((await other.post('verify', { email, otp })).statusCode, 400)
    const ok = await site.post('verify', { email, otp })
    assert.equal(ok.statusCode, 200)
    const cookie = ok.cookies?.find((c) => c.startsWith('__Host-studio.session='))
    assert.ok(cookie && /Secure/.test(cookie) && /HttpOnly/.test(cookie) && !/Domain=/i.test(cookie))
    const value = cookie.split(';')[0]
    assert.equal((await site.session(value)).json().account.email, email)
    assert.equal((await other.session(value)).json().account, null)
  }
})
