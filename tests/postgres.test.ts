import { grantAccess } from '../server/grants.ts'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { buildApp } from '../server/app.ts'
import { openPostgres } from '../server/postgres.ts'
import { member, deliver } from './authFixture.ts'
import { database, connection, migrate } from '../server/database.ts'
import { disposable } from './disposable.ts'
import { sample, type Project } from '../shared/resume.ts'
import { modelTurn } from '../server/modelTurn.ts'

const pg = { skip: !process.env.TEST_DATABASE_URL }
async function setup(t: TestContext) {
  const db = await disposable()
  const sql = database(db.url)
  const a = openPostgres(db.url),
    b = openPostgres(db.url)
  t.after(async () => {
    await Promise.all([a.close(), b.close(), sql.end()])
    await db.drop()
  })
  const login = await member(a)
  const p = await a.get(login.owner, (await a.summaries(login.owner))[0].id)
  return { ...db, sql, a, b, p, ...login }
}
function config(t: TestContext, settings: Record<string, string>) {
  for (const [key, value] of Object.entries(settings)) {
    const old = process.env[key]
    process.env[key] = value
    t.after(() => {
      if (old === undefined) delete process.env[key]
      else process.env[key] = old
    })
  }
}
const pricing = {
  AI_PRICE_REVISION: 'synthetic',
  AI_ATTEMPT_MICROS: '10',
  AI_DAILY_MICROS: '120',
  AI_SHARED_DAILY_CALLS: '50',
}

test('hosted storage fails closed and remote options cannot disable TLS', () => {
  assert.throws(() => connection(undefined), /DATABASE_URL/)
  assert.throws(() => connection('postgres://dev@db.example/studio?sslmode=disable'))
  assert.throws(() => connection('postgres://dev@db-pooler.example/studio', true))
  assert.throws(() => connection('postgres://dev@ep-example.neon.tech/studio'))
  const opts = connection(
    'postgres://dev@ep-example-pooler.neon.tech/studio?sslmode=require&host=localhost',
  )
  assert.deepEqual(opts.ssl, { rejectUnauthorized: true })
  assert.equal(opts.host, 'ep-example-pooler.neon.tech')
})

test('async reservation denial cannot dispatch the model', async () => {
  let calls = 0
  const turn = modelTurn(
    async () => {
      throw new Error('over quota')
    },
    async () => {
      calls++
      return ''
    },
    2,
  )
  await assert.rejects(turn.call({ system: '', context: {}, maxTokens: 1 }), /over quota/)
  assert.equal(calls, 0)
})

test('concurrent first opens create exactly one workspace per identity', pg, async (t) => {
  const { a, b, token, owner, sql } = await setup(t)
  await sql.query('DELETE FROM studio.owners WHERE id=$1', [owner])
  const [x, y] = await Promise.all([a.member(token), b.member(token)])
  assert.equal(x, y)
  assert.equal((await a.summaries(x)).length, 1)
  await sql.query("UPDATE studio.owners SET status='disabled'")
  await assert.rejects(b.member(token), { status: 401 })
})
test('migration is repeatable, serialized and rejects checksum drift', pg, async (t) => {
  const { sql, url } = await setup(t)
  await Promise.all([migrate(url), migrate(url)])
  assert.equal((await sql.query('SELECT name FROM studio.migrations')).rowCount, 4)
  await sql.query("UPDATE studio.migrations SET checksum='modified'")
  await assert.rejects(migrate(url), /history/)
})

test('recycled connections preserve the session, latest save and version history', pg, async (t) => {
  const { a, b, owner, token, p, sql } = await setup(t)
  const saved = await a.save(owner, p, 'Before reconnect', { token })
  assert.deepEqual(await b.get(owner, p.id), saved)
  // setup() created a unique database for this test. Only recycle its idle clients.
  const result = await sql.query(`SELECT pg_terminate_backend(pid, 3000) AS closed
    FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()
    AND application_name='studio' AND state='idle'`)
  assert.ok(result.rows.length >= 2 && result.rows.every((r) => r.closed))
  assert.equal(await a.identify(token), owner)
  assert.deepEqual(await b.get(owner, p.id), saved)
  await assert.rejects(b.save(owner, p, 'Duplicate', { token }), { status: 409 })
  assert.equal((await a.history(owner, p.id)).length, 2)
})

test('liveness and a cookie-free welcome avoid SQL even during an outage', async (t) => {
  const store = openPostgres('postgres://local@127.0.0.1:1/studio')
  await store.close()
  const { app } = buildApp(store, false, undefined, deliver)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server[Symbol.asyncDispose]())
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  assert.equal((await fetch(url + '/health')).status, 200)
  const welcome = await fetch(url + '/api/session?welcome=1')
  assert.equal(welcome.status, 200)
  assert.equal(welcome.headers.get('set-cookie'), null)
  const workspace = await fetch(url + '/api/session')
  assert.equal(workspace.status, 200)
  assert.equal(workspace.headers.get('set-cookie'), null)
})

test(
  'two writers, atomic snapshot rollback, restart, history gaps and isolated export',
  pg,
  async (t) => {
    const { sql, a, b, p, owner, token, url } = await setup(t)
    const other = await member(a)
    const copy = await b.get(owner, p.id)
    p.resume = { ...p.resume, name: 'Author A' }
    copy.resume = { ...copy.resume, name: 'Author B' }
    const saves = await Promise.allSettled([
      a.save(owner, p, 'save', { token }),
      b.save(owner, copy, 'save', { token }),
    ])
    assert.equal(saves.filter((s) => s.status === 'fulfilled').length, 1)
    assert.equal(saves.find((s) => s.status === 'rejected')?.reason.status, 409)
    const saved = await b.get(owner, p.id)
    assert.equal(saved.version, 2)
    await sql.query(
      "ALTER TABLE studio.versions ADD CONSTRAINT simulated_failure CHECK(reason<>'fault')",
    )
    await assert.rejects(a.save(owner, saved, 'fault', { token }), { code: '23514' })
    assert.deepEqual(await b.get(owner, p.id), saved)
    const third = await a.save(owner, saved, 'restore', { token })
    const fresh = openPostgres(url)
    try {
      assert.deepEqual(await fresh.get(owner, p.id), third)
    } finally {
      await fresh.close()
    }
    await sql.query('DELETE FROM studio.versions WHERE project=$1 AND version=2', [p.id])
    let body = '{"account":null'
    for await (const part of b.archive(owner)) body += part
    const data = JSON.parse(body)
    assert.deepEqual(
      data.versions.map((v: { version: number }) => v.version),
      [1, 3],
    )
    assert.deepEqual(data.projects, [third])
    await assert.rejects(b.history(other.owner, p.id), { status: 404 })
    await assert.rejects(b.remove(other.owner, p.id, other.token, 3), { status: 404 })
    await assert.rejects(a.save(other.owner, third, 'oops', { token: other.token }), { status: 404 })
    const stream = a.archive(owner)
    await stream.next()
    await b.save(owner, third, 'changed', { token })
    await assert.rejects(stream.next(), { status: 409 })
  },
)

test('project capacity is enforced for parallel writes', pg, async (t) => {
  const { a, b, owner, token } = await setup(t)
  for (let i = 0; i < 28; i++) await a.create(owner, 'Test', sample, {}, { token })
  const results = await Promise.allSettled([
    a.create(owner, 'A', sample, {}, { token }),
    b.create(owner, 'B', sample, {}, { token }),
  ])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal((await a.summaries(owner)).length, 30)
})
test('expired sessions are denied before cleanup and workspaces survive sweeps', pg, async (t) => {
  const { a, b, owner, token, sql } = await setup(t)
  await sql.query(`UPDATE studio_session SET "expiresAt"=now()-interval '1 minute'`)
  assert.equal(await a.identify(token), undefined)
  await Promise.all([a.clean(), b.clean()])
  assert.equal((await a.summaries(owner)).length, 1)
  assert.equal((await sql.query('SELECT FROM studio_session')).rowCount, 0)
})
test(
  'shared quota, personal refund and reservations serialize across independent pools',
  pg,
  async (t) => {
    config(t, pricing)
    const { sql, a, b, owner, token } = await setup(t)
    const next = token
    const results = await Promise.allSettled(
      Array.from({ length: 14 }, (_, i) => (i % 2 ? a : b).reserve(owner, true, next)),
    )
    const ok = results.filter((r) => r.status === 'fulfilled')
    assert.equal(ok.length, 10)
    assert.equal(results.filter((r) => r.status === 'rejected' && r.reason.status === 429).length, 4)
    await Promise.all([ok[0].value(), ok[0].value()])
    assert.equal((await sql.query('SELECT count FROM studio.usage')).rows[0].count, 9)
    await b.reserve(owner, true, next)
    await a.reserve(owner, false, next)
    await assert.rejects(b.reserve(owner, false, next), /shared daily/)
    await a.deleteAccount(owner, next)
    assert.equal((await sql.query('SELECT count FROM studio.daily_attempts')).rows[0].count, 12)
    assert.equal(
      (await sql.query('SELECT FROM studio.reservations WHERE owner IS NOT NULL')).rowCount,
      0,
    )
  },
)

test(
  'expired and cancelled leases cannot publish late replies, even on an explicit retry',
  pg,
  async (t) => {
    const { sql, a, b, p, owner, token } = await setup(t)
    const thread = p.threads[0].id
    const turn = randomUUID()
    const claim = () => a.claim(owner, p, thread, turn, 'request', token)
    const lease = await claim()
    await assert.rejects(b.claim(owner, p, thread, turn, 'other', token), { status: 409 })
    await assert.rejects(b.claim(owner, p, thread, randomUUID(), 'second', token), /progress/)
    await b.interrupt(owner, turn, lease)
    const retry = await claim()
    await assert.rejects(a.save(owner, p, 'late', { turn, lease, token }), { status: 409 })
    await sql.query("UPDATE studio.turns SET expires=now()-interval '1 minute'")
    await assert.rejects(a.save(owner, p, 'expired', { turn, lease: retry, token }), { status: 409 })
    await assert.rejects(claim(), /may already/)
    assert.equal(await a.active(owner, thread), false)
    const fresh = randomUUID()
    const key = await b.claim(owner, p, thread, fresh, 'new', token)
    await a.logout(token)
    await assert.rejects(b.save(owner, p, 'signed out', { token, turn: fresh, lease: key }), {
      status: 401,
    })
    assert.deepEqual(await b.get(owner, p.id), p)
    assert.equal((await b.history(owner, p.id)).length, 1)
  },
)

test(
  'two HTTP workers share claims, replay a committed copy once and leave the original intact',
  pg,
  async (t) => {
    config(t, { ...pricing, ENABLE_BEDROCK: 'true' })
    const { a, b, owner, token, sql, cookie } = await setup(t)
    const base = await a.create(owner, 'Original', sample, {}, { token })
    function gate() {
      let resolve!: () => void
      const promise = new Promise<void>((complete) => {
        resolve = complete
      })
      return { promise, resolve }
    }
    const started = gate(),
      finish = gate()
    let calls = 0
    async function worker(store: typeof a) {
      const { app } = buildApp(
        store,
        false,
        async ({ onUsage }) => {
          calls++
          onUsage?.({ inputTokens: 101, outputTokens: 12 })
          if (calls === 1) {
            started.resolve()
            await finish.promise
          }
          return JSON.stringify({ text: 'Your design systems work is relevant.', edits: [] })
        },
        deliver,
      )
      const server = app.listen(0, '127.0.0.1')
      await once(server, 'listening')
      t.after(() => server[Symbol.asyncDispose]())
      return 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    }
    const first = await worker(a),
      second = await worker(b)
    const welcome = await fetch(first + '/api/session')
    assert.equal(welcome.headers.get('set-cookie'), null)
    assert.deepEqual((await welcome.json()).projects, [])
    assert.equal((await sql.query('SELECT FROM studio.owners')).rowCount, 1)
    const post = async (host: string, data: object, expected = 200): Promise<Project> => {
      const response = await fetch(host + '/api/projects/' + base.id, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie },
        body: JSON.stringify(data),
      })
      const result = await response.json()
      assert.equal(response.status, expected, result.error)
      return result
    }
    const common = {
      type: 'chat',
      ai: true,
      version: 1,
      thread: base.threads[0].id,
      allowImages: false,
      direct: true,
    }
    const request = {
      ...common,
      revision: 0,
      rowRevision: 1,
      turnId: randomUUID(),
      text: 'How well do I fit? Advice only.\nJob description: Designer at Northwind. Build design systems.',
    }
    const pending = post(first, request)
    await Promise.race([pending, started.promise])
    try {
      await post(second, request, 409)
      assert.equal(calls, 1)
    } finally {
      finish.resolve()
    }
    const original = await pending
    assert.deepEqual(await post(second, request), original)
    assert.equal(calls, 1)
    await post(second, { type: 'rename', version: 1, rowRevision: 1, title: 'Stale' }, 409)
    const action = {
      ...common,
      revision: 1,
      rowRevision: 2,
      turnId: randomUUID(),
      text: 'Please make a separate copy for this job and tailor just the summary in that copy. Keep my original exactly as it is.',
    }
    const copy = await post(second, action)
    assert.equal(copy.originalId, base.id)
    assert.deepEqual(await post(first, action), copy)
    await post(first, { ...action, text: 'Different request' }, 409)
    assert.equal(calls, 2)
    assert.equal((await a.summaries(owner)).length, 3)
    assert.deepEqual(await b.get(owner, base.id), original)
    assert.equal((await sql.query('SELECT count FROM studio.daily_attempts')).rows[0].count, 2)
    const receipts = await sql.query(
      'SELECT outcome,input_tokens,output_tokens FROM studio.reservations',
    )
    assert.deepEqual(
      receipts.rows,
      Array(2).fill({ outcome: 'returned', input_tokens: 101, output_tokens: 12 }),
    )
  },
)

test('protect projects across reused restricted connections', pg, async (t) => {
  const { sql, url, owner, p } = await setup(t)
  const roles = ['api', 'worker'].map((name) => 'test_' + name + '_' + randomUUID().replaceAll('-', ''))
  const links = roles.map((role) => {
    const next = new URL(url)
    next.username = role
    next.password = randomUUID().replaceAll('-', '')
    return next
  })
  const sessions = links.map((link) => database(link.href))
  const app = openPostgres(links[0].href)
  const worker = openPostgres(links[1].href)
  try {
    for (const [i, role] of roles.entries())
      await sql.query('CREATE ROLE ' + role + " LOGIN PASSWORD '" + links[i].password + "'")
    await grantAccess(url, roles[0], roles[1])
    assert.deepEqual(await app.get(owner, p.id), p)
    const login = await member(app)
    await assert.rejects(app.get(login.owner, p.id), { status: 404 })
    assert.equal((await app.dashboard(login.owner)).projects.length, 1)
    assert.equal((await app.history(owner, p.id)).length, 1)
    const created = await app.create(login.owner, 'Member', sample, {}, login)
    await app.deleteAccount(login.owner, login.token)
    assert.equal(
      (await sql.query('SELECT FROM studio.versions WHERE project=$1', [created.id])).rowCount,
      0,
    )
    const c = await sessions[0].connect()
    try {
      await c.query('BEGIN')
      await c.query("SELECT set_config('studio.owner',$1,true)", [owner])
      assert.equal((await c.query('SELECT FROM studio.projects')).rowCount, 1)
      assert.equal((await c.query('SELECT FROM studio.versions')).rowCount, 1)
      await c.query('COMMIT')
      assert.equal((await c.query('SELECT FROM studio.projects')).rowCount, 0)
      assert.equal((await c.query('SELECT FROM studio.versions')).rowCount, 0)
      await assert.rejects(c.query('DELETE FROM studio.versions'), { code: '42501' })
    } finally {
      c.release()
    }
    await assert.rejects(app.clean(), { code: '42501' })
    await assert.rejects(sessions[1].query('SELECT FROM studio.projects'), { code: '42501' })
    await assert.rejects(sessions[0].query('SELECT FROM studio_identity.retired'), { code: '42501' })
    assert.equal(await worker.clean(), true)
    assert.equal((await app.summaries(owner)).length, 1)
  } finally {
    await Promise.all([...sessions.map((s) => s.end()), app.close(), worker.close()])
    for (const role of roles) {
      if ((await sql.query('SELECT FROM pg_roles WHERE rolname=$1', [role])).rowCount)
        await sql.query('DROP OWNED BY ' + role + '; DROP ROLE ' + role)
    }
  }
})
