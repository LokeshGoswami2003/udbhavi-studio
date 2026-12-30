import { randomUUID, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import assert from 'node:assert/strict'
import { openPostgres, type PostgresStore } from '../server/postgres.ts'
import { buildApp } from '../server/app.ts'
import { disposable } from './disposable.ts'

process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')
process.env.AI_PRICE_REVISION = 'test'
process.env.AI_ATTEMPT_MICROS = '1'
process.env.AI_DAILY_MICROS = '500'
const mail = new Map<string, string>()
export async function deliver(email: string, code: string) {
  mail.set(email, code)
}
export async function login(url: string, email = randomUUID() + '@example.org') {
  const post = (name: string, body: object) =>
    fetch(url + '/auth/' + name, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const sent = await post('code', { email })
  assert.equal(sent.status, 200)
  const response = await post('verify', { email, otp: mail.get(email) })
  assert.equal(response.status, 200)
  const cookie = response.headers.getSetCookie()[0].split(';')[0]
  const session = await fetch(url + '/session', { headers: { cookie } })
  assert.equal(session.status, 200)
  assert.equal((await session.json()).account.email, email)
  return cookie
}
export async function member(store: PostgresStore) {
  const { app } = buildApp(store, false, undefined, deliver)
  const server = app.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const email = randomUUID() + '@example.org'
    const cookie = await login(
      'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api',
      email,
    )
    const { owner, token } = (
      await store.pool.query(
        `SELECT o.id AS owner,s.id AS token FROM studio.owners o
      JOIN studio_session s ON o.auth_user_id=s."userId" JOIN studio_user u ON u.id=o.auth_user_id WHERE u.email=$1`,
        [email],
      )
    ).rows[0]
    return { owner: String(owner), token: String(token), cookie }
  } finally {
    await server[Symbol.asyncDispose]()
  }
}

export async function fixture(model?: Parameters<typeof buildApp>[2]) {
  const db = await disposable()
  const store = openPostgres(db.url)
  const { app } = buildApp(store, false, model, deliver)
  return {
    app,
    store,
    dispose: async () => {
      await store.close()
      await db.drop()
    },
  }
}

export async function browserMember(
  page: import('@playwright/test').Page,
  url: string,
  store: PostgresStore,
) {
  const user = await member(store)
  const split = user.cookie.indexOf('=')
  await page
    .context()
    .addCookies([
      { url, name: user.cookie.slice(0, split), value: user.cookie.slice(split + 1), httpOnly: true },
    ])
  return user
}
