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
