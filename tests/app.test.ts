import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { buildApp } from '../server/app.ts'
import { openStore } from '../server/store.ts'
import { parseProposal, localEdit } from '../server/assistant.ts'
import { renderPDF } from '../server/pdf.ts'
import { blank, sample, templates, demoEdit, type Project } from '../shared/resume.ts'
import { chatStream, maxThreads } from '../shared/chat.ts'
import { sendChat } from '../client/io.ts'
import { randomUUID } from 'node:crypto'
import type { AddressInfo } from 'node:net'

test('a terminal chat event releases an open response without waiting for the connection to close', async (t) => {
  const events = [{ project: { id: 'saved' } }, { error: 'Busy', status: 429 }]
  let cancelled = 0
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(JSON.stringify(events.shift()) + '\n'))
      },
      cancel() { cancelled++ },
    })
    return new Response(stream, { headers: { 'Content-Type': chatStream } })
  })
  assert.equal((await sendChat('/test', {}, {})).id, 'saved')
  await assert.rejects(sendChat('/test', {}, {}), { message: 'Busy', status: 429 })
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal(fetch.mock.callCount(), 2)
  assert.equal(cancelled, 2)
})

async function studio(t: TestContext, model?: Parameters<typeof buildApp>[2]) {
  const { app, store } = buildApp(':memory:', false, model)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    store.db.close()
  })
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api'
  function browser() {
    let cookie = ''
    return async (path: string, body?: object, status = 200, origin?: string) => {
      const res = await fetch(url + path, {
        method: body ? 'POST' : 'GET',
        headers: { cookie, 'Content-Type': 'application/json', ...(origin ? { origin } : {}) },
        body: JSON.stringify(body),
      })
      cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie
      const data = await res.json()
      assert.equal(res.status, status, JSON.stringify(data).slice(0, 140))
      return data
    }
  }
  return { browser, store }
}

test('chat creates one versioned copy per turn, even after a repair and a lost response', async t => {
  const previous = process.env.ENABLE_BEDROCK
  process.env.ENABLE_BEDROCK = 'true'
  t.after(() => {
    if (previous === undefined) delete process.env.ENABLE_BEDROCK
    else process.env.ENABLE_BEDROCK = previous
  })
  let calls = 0
  const summary = 'Product designer with 7 years of experience building design systems.'
  const { browser, store } = await studio(t, async ({ context }) => {
    calls++
    if (calls === 1) return JSON.stringify({text:'Your design systems work is relevant.', edits:[]})
    assert.match(String(context.jobDescription), /Northwind/)
    if (calls === 2) return '{'
    return JSON.stringify({text:'I can’t create a separate copy.', edits:[{op:'set',path:'summary',value:summary}]})
  })
  const user = browser()
  await user('/session')
  await user('/account/signup', {name:'Taylor',email:'taylor@example.org',password:randomUUID()})
  const base = await user('/projects',{title:'Master', resume:sample})
  const path = '/projects/' + base.id
  const body = {type:'chat', ai:true, direct:true, version:1, thread:base.threads[0].id, allowImages:false}
  const original = await user(path,{...body,revision:0,turnId:randomUUID(),
    text:'How well do I fit? Advice only.\nJob description: Designer at Northwind. Build design systems.'})
  const action = {...body, revision:1, turnId:randomUUID(),
    text:'Please make a separate copy for this job and tailor just the summary in that copy. Keep my original exactly as it is.'}
  const copy = await user(path,action)
  assert.notEqual(copy.id,base.id)
  assert.equal(copy.originalId,base.id)
  assert.equal(copy.jobCopy,true)
  assert.match(copy.threads[0].jobDescription,/Northwind/)
  assert.deepEqual(copy.resume,base.resume)
  assert.equal(copy.threads[0].messages.at(-1).reviewOnly,true)
  assert.equal(copy.threads[0].messages.at(-1).change.value,summary)
  assert.deepEqual(await user(path,action),copy)
  assert.deepEqual(await user(path+'?copyTurn='+action.turnId),copy)
  await user(path,{...action,text:'A different request'},409)
  const save = {type:'reply',accept:true,thread:copy.threads[0].id,version:1,revision:1,index:1}
  const updated = await user('/projects/'+copy.id,save)
  assert.deepEqual(updated.resume,{...base.resume,summary})
  await user('/projects/'+copy.id, save, 409)
  assert.deepEqual(await user(path,action),updated)
  assert.deepEqual(await user(path),original)
  assert.equal((await user(path+'/history')).length,1)
  assert.equal(calls,3)
  assert.equal(store.db.prepare('SELECT count FROM usage').get()?.count,2)
  assert.equal(store.db.prepare('SELECT count FROM daily_attempts').get()?.count,3)
  const owner = String(store.db.prepare('SELECT id FROM users WHERE email IS NOT NULL').get()?.id)
  for (let i=0;i<8;i++) store.reserve(owner)
  const error = await user(path,{...action,turnId:randomUUID()},429)
  assert.ok(error.resetAt > Date.now())
  assert.deepEqual(await user(path),original)
  assert.equal(calls,3)
})

test('only an opening generated for this applicant gets Kimi credit after reload', async (t) => {
  const previous = process.env.ENABLE_BEDROCK
  process.env.ENABLE_BEDROCK = 'true'
  t.after(() => {
    if (previous === undefined) delete process.env.ENABLE_BEDROCK
    else process.env.ENABLE_BEDROCK = previous
  })
  const { browser } = await studio(t, async () => JSON.stringify({
    text: 'Who used your catalogue?',
    resume: { name: 'Taylor Example', projects: [{ title: 'Library catalogue' }] },
  }))
  const user = browser(), other = browser()
  await user('/session')
  await other('/session')
  await user('/account/signup', { name: 'Taylor', email: 'taylor@example.org', password: 'fictional-test-only' })
  const draft = await user('/draft', { mode: 'draft', text: 'Taylor Example\nLibrary catalogue', resume: blank() })
  const data = { title: 'Library', resume: draft.resume, review: draft.text }
  const saved = await user('/projects', data)
  const loaded: Project = await user('/projects/' + saved.id)
  const first = loaded.threads[0].messages[0]
  assert.equal(first.provider, 'kimi')
  assert.equal(first.base, undefined)
  const edited = await user('/projects', { ...data, review: 'Another question?' })
  assert.equal(edited.threads[0].messages[0].provider, undefined)
  assert.equal((await other('/projects', data)).threads[0].messages[0].provider, undefined)
})

test('keeps accounts, versions and chats separate and checks stale writes', async (t) => {
  const { browser, store } = await studio(t)
  const user = browser(),
    other = browser()
  const session = await user('/session')
  const path = '/projects/' + session.projects[0].id
  const first: Project = await user(path)
  const cmd = { type: 'reply', index: 1, thread: first.threads[0].id, accept: true, version: 1 }
  await other('/session')
  await other(path, undefined, 404)
  await other(path + '/history', undefined, 404)
  await other(path + '/history/1', undefined, 404)
  await user(path + '/history/999', undefined, 404)
  assert.deepEqual(await user(path + '/history/1'), sample)
  await other(path, cmd, 404)
  await user(path, cmd, 403, 'https://example.org')
  const edited: Project = await user(path, cmd)
  assert.equal(edited.version, 2)
  assert.equal(edited.resume.summary, demoEdit.change!.value)
  assert.deepEqual(edited.resume.experience, sample.experience)
  await user(path, cmd, 409)
  await user(path, { type: 'restore', version: 1, target: 1, field: 'summary' }, 409)
  await user(path, { type: 'restore', version: 2, target: 1, field: 'unknown' }, 400)
  await user(path, { type: 'restore', version: 2, target: 1, field: 'skills' }, 409)
  await user(
    path,
    { type: 'chat', version: 2, thread: cmd.thread, text: 'Rewrite that', ai: true, pages: 1 },
    403,
  )
  const restored: Project = await user(path, { type: 'restore', target: 1, version: 2 })
  assert.deepEqual(restored.resume, sample)
  assert.equal((await user(path + '/history')).length, 3)
  const chat = {
    thread: cmd.thread,
    version: restored.version,
    revision: restored.threads[0].revision ?? 0,
  }
  const remove = { type: 'deleteThread', ...chat }
  await other(path, remove, 404)
  await user(path, { ...remove, revision: undefined }, 400)
  await user(path, { type: 'renameThread', ...chat, title: '    ' }, 400)
  const renamed: Project = await user(path, { type: 'renameThread', ...chat, title: ' A custom name ' })
  assert.equal(renamed.threads[0].title, 'A custom name')
  await user(path, remove, 409)
  const clean: Project = await user(path, { ...remove, revision: renamed.threads[0].revision })
  assert.notEqual(clean.threads[0].id, cmd.thread)
  assert.deepEqual(clean.threads[0].messages, [])
  assert.deepEqual(clean.resume, restored.resume)
  assert.equal(clean.version, restored.version)
  assert.equal((await user(path + '/history')).length, 3)
  // Another tab still has the deleted chat open. No edit should migrate to the new chat.
  await user(path, { type: 'chat', ...chat, text: 'Change my title to Analyst', ai: false }, 409)
  await user(path, { ...cmd, version: clean.version }, 409)
  const add = { type: 'thread', version: clean.version }
  for (let n = 1; n < maxThreads; n++) await user(path, add)
  await user(path, add, 409)
  await user(path, { ...remove, thread: clean.threads[0].id, revision: 0 })
  const refilled: Project = await user(path, add)
  assert.equal(refilled.threads.length, maxThreads)
  assert.deepEqual(refilled.resume, clean.resume)
  assert.equal(refilled.version, clean.version)
  const account = { name: 'Tester', email: 'tester@example.com', password: 'fictional-test-only' }
  await user('/account/signup', account)
  assert.equal((await user('/session')).account.name, 'Tester')
  await user('/account/logout', {})
  await user(path, undefined, 401)
  await user('/session')
  await user('/account/login', { ...account, password: 'incorrect test' }, 401)
  const guestProject = await user('/projects', { title: 'Private guest draft' })
  const guestPath = '/projects/' + guestProject.id
  await user(guestPath, { type: 'save', version: 1, resume: sample })
  await user('/account/login', account, 409)
  assert.equal((await user(guestPath)).version, 2)
  await user('/account/login', { ...account, transfer: true })
  assert.equal((await user('/session')).projects.length, 2)
  assert.equal((await user(guestPath + '/history')).length, 2)
  const archive = await user('/account/export')
  assert.equal(archive.projects.length, 2)
  assert.equal(archive.versions.length, 5)
  assert.deepEqual(Object.keys(archive.account).sort(), ['email', 'name'])
  await other(guestPath, undefined, 404)
  await other('/account/export', undefined, 403)
  assert.equal((await user(path)).version, 3)
  const owner = String(store.db.prepare('SELECT id FROM users WHERE email=?').get(account.email)?.id)
  const refund = store.reserve(owner)
  refund()
  refund()
  for (let i = 0; i < 10; i++) store.reserve(owner)
  assert.throws(() => store.reserve(owner), /limit reached/)
  assert.equal(store.db.prepare('SELECT SUM(count) AS n FROM daily_attempts').get()?.n, 11)
})

test('only configured IDs bypass both daily caps and leave the shared budget intact', (t) => {
  const previous = process.env.AI_UNLIMITED_USER_IDS
  process.env.AI_UNLIMITED_USER_IDS = 'first, second '
  const store = openStore(':memory:')
  t.after(() => {
    store.db.close()
    if (previous === undefined) delete process.env.AI_UNLIMITED_USER_IDS
    else process.env.AI_UNLIMITED_USER_IDS = previous
  })
  for (const id of ['first', 'second', 'other', 'new']) {
    store.db
      .prepare('INSERT INTO users(id,name,email) VALUES(?,?,?)')
      .run(id, 'Same', id + '@example.org')
  }
  for (let i = 0; i < 55; i++) store.reserve('first')
  assert.equal(store.db.prepare('SELECT count FROM daily_attempts').get()?.count, 0)
  assert.equal(store.db.prepare('SELECT count FROM usage').get()?.count, 55)
  for (let i = 0; i < 10; i++) store.reserve('other')
  assert.throws(() => store.reserve('other'), /limit reached/)
  store.db.exec('UPDATE daily_attempts SET count=50')
  assert.throws(() => store.reserve('new'), /limit reached/)
  store.reserve('first')
  store.reserve('second')
  assert.equal(store.db.prepare('SELECT count FROM daily_attempts').get()?.count, 50)
})

test('layout and local editing work without a model', () => {
  assert.match(localEdit(sample, 'Check layout', 2).text, /2 pages/)
  assert.equal(localEdit(sample, 'Fit to one page', 2).change?.value, 'Compact')
  assert.equal(localEdit(sample, 'set title to Platform Engineer', 1).change?.value, 'Platform Engineer')
  assert.equal(localEdit(sample, 'Invent 100% growth', 1).change, undefined)
})
test('rejects unexpected model fields and changed figures', () => {
  const propose = (field: string, value: string) =>
    parseProposal(JSON.stringify({ text: 'Consider this', change: { field, value } }), sample)
  assert.throws(() => propose('name', 'Impostor'))
  assert.equal(propose('summary', '10 years').change, undefined)
  assert.equal(propose('summary', '7 years designing products').change?.field, 'summary')
  assert.equal(propose('summary', '7 years https://example.com').change, undefined)
})
test('all templates render and long content flows to another page', async () => {
  for (const template of templates) {
    const data = await renderPDF({ ...sample, template })
    assert.equal(data.subarray(0, 5).toString(), '%PDF-')
    assert.equal(data.toString('binary').match(/\/Count (\d+)/)?.[1], '1', template)
    assert.match(data.toString('binary'), /mailto:maya@example.com/)
  }
  const extended = await renderPDF({
    ...sample,
    experience: Array(14).fill(sample.experience[0]),
  })
  assert.match(extended.toString('binary'), /\/Count [2-9]\b/)
})

test('a stale writer cannot overwrite a new chat even at the same document version', () => {
  const { store } = buildApp(':memory:')
  try {
    const owner = store.guest()
    const original = store.create(owner, 'Example', sample)
    const stale = store.get(owner, original.id)
    original.threads[0].messages.push({ from: 'you', text: 'Take a look' })
    store.save(owner, original)
    assert.throws(() => store.save(owner, stale, 'Manual edit'), /changed/)
    assert.deepEqual(store.get(owner, original.id), original)
  } finally {
    store.db.close()
  }
})
test('production origins are validated and logout expires the secure host cookie', async (t) => {
  const old = process.env.PUBLIC_ORIGIN
  t.after(() => {
    if (old === undefined) delete process.env.PUBLIC_ORIGIN
    else process.env.PUBLIC_ORIGIN = old
  })
  process.env.PUBLIC_ORIGIN = 'http://bad.example/path'
  assert.throws(() => buildApp(':memory:'), /canonical HTTPS/)
  process.env.PUBLIC_ORIGIN = 'https://studio.example'
  const { app, store } = buildApp(':memory:')
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    store.db.close()
  })
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api'
  const response = await fetch(url + '/session')
  const cookie = response.headers.get('set-cookie')!.split(';')[0]
  assert.match(cookie, /^__Host-studio=/)
  const result = await fetch(url + '/account/logout', {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/json', origin: process.env.PUBLIC_ORIGIN },
    body: '{}',
  })
  assert.match(result.headers.get('set-cookie')!, /^__Host-studio=;.*Path=\/;.*Secure/)
  assert.ok(result.headers.get('x-request-id'))
})

test('failed guest creation rolls back every write and a retry can start a session', (t) => {
  const store = openStore(':memory:')
  const { db } = store
  t.after(() => db.close())
  for (const [table, action] of [['versions', 'ABORT'], ['sessions', 'ROLLBACK']]) {
    db.exec(`CREATE TEMP TRIGGER fail_insert BEFORE INSERT ON ${table}
      BEGIN SELECT RAISE(${action}, 'simulated write failure'); END`)
    assert.throws(() => store.startGuestSession(''), /simulated write failure/)
    assert.equal(db.isTransaction, false)
    for (const name of ['users', 'sessions', 'projects', 'versions']) {
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ' + name).get()?.n, 0, name)
    }
    db.exec('DROP TRIGGER fail_insert')
  }
  const { owner, token } = store.startGuestSession('')
  assert.equal(store.identify(token), owner)
  assert.equal(store.guestWork(owner).length, 0)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM versions').get()?.n, 1)
})

test('guest creation is limited independently of returning sessions', async (t) => {
  const { app, store } = buildApp(':memory:')
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    store.db.close()
  })
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/session'
  let cookie = ''
  for (let n = 0; n < 20; n++) {
    const res = await fetch(url)
    assert.equal(res.status, 200)
    cookie = res.headers.get('set-cookie')!.split(';')[0]
    await res.json()
  }
  assert.equal((await fetch(url)).status, 429)
  assert.equal((await fetch(url, { headers: { cookie } })).status, 200)
  assert.equal(store.db.prepare('SELECT COUNT(*) AS total FROM users').get()?.total, 20)
})
test('a cancelled or oversized preview does not block the next document', async () => {
  const { compose } = await import('../server/renderQueue.ts')
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(compose(sample, controller.signal), /cancelled/)
  const long = { ...sample, experience: [{ ...sample.experience[0], details: 'A\n'.repeat(1150) }] }
  await assert.rejects(compose(long), /12-page limit/)
  const next = await compose(sample)
  assert.equal(next.layout.pages, 1)
  assert.equal(next.pdf.subarray(0, 5).toString(), '%PDF-')
})

test('a worker dispatch failure releases the queue for the following PDF', async () => {
  const { compose } = await import('../server/renderQueue.ts')
  // Functions cannot be cloned across worker threads. Queue the failure
  // behind a real render to exercise dispatch outside the Promise constructor.
  const invalid = { ...sample, uncloneable: () => {} }
  const first = compose(sample)
  const rejected = assert.rejects(compose(invalid), { status: 503 })
  const next = compose({ ...sample, name: 'Taylor Example' })
  const [before, , after] = await Promise.all([first, rejected, next])
  assert.ok(Buffer.isBuffer(after.pdf))
  assert.equal(after.pdf.subarray(0, 5).toString(), '%PDF-')
  assert.equal(before.pdf.subarray(0, 5).toString(), '%PDF-')
  assert.notDeepEqual(after.pdf, before.pdf)
})

test('natural chat copy request with inline role returns valid JSON project when streaming without deltas', async (t) => {
  const previous = process.env.ENABLE_BEDROCK
  process.env.ENABLE_BEDROCK = 'true'
  t.after(() => {
    if (previous === undefined) delete process.env.ENABLE_BEDROCK
    else process.env.ENABLE_BEDROCK = previous
  })
  const { app, store } = buildApp(':memory:', false, async () => {
    throw new Error('should not call model for copy-only clarification')
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    store.db.close()
  })
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api'
  const sRes = await fetch(url + '/session')
  let cookie = sRes.headers.get('set-cookie')!.split(';')[0]
  await sRes.json()
  const up = await fetch(url + '/account/signup', {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Alex', email: 'alex.copy@example.org', password: randomUUID() }),
  })
  cookie = up.headers.get('set-cookie')?.split(';')[0] ?? cookie
  assert.equal(up.status, 200)
  const createdRes = await fetch(url + '/projects', {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Alex Patel', resume: sample }),
  })
  const base: Project = await createdRes.json()
  const res = await fetch(url + '/projects/' + base.id, {
    method: 'POST',
    headers: {
      cookie,
      'Content-Type': 'application/json',
      Accept: 'application/x-ndjson',
    },
    body: JSON.stringify({
      type: 'chat',
      ai: true,
      direct: true,
      version: 1,
      revision: 0,
      turnId: randomUUID(),
      thread: base.threads[0].id,
      allowImages: false,
      text: 'Can you make a copy of this résumé for a Customer Success job at Northstar Cloud? They want onboarding, Zendesk, Salesforce CRM, and quarterly business reviews.',
    }),
  })
  assert.equal(res.status, 200)
  const raw = await res.text()
  const payload = JSON.parse(raw)
  assert.equal(payload.jobCopy, true)
  assert.equal(payload.originalId, base.id)
  assert.ok(payload.resume?.role !== undefined, 'Expected direct Project object, not wrapped { project }')
  assert.match(payload.threads[0].jobDescription, /Northstar Cloud/)
  assert.match(payload.title, /^Northstar Cloud · Customer Success job/)
  assert.equal(store.db.prepare('SELECT count FROM usage').get()?.count ?? 0, 0)
})

test('copy titles deduplicate cleanly, ambiguous destinations clarify without writing, and shared limits stay distinct', async (t) => {
  const prevBedrock = process.env.ENABLE_BEDROCK
  const prevShared = process.env.AI_SHARED_DAILY_CALLS
  process.env.ENABLE_BEDROCK = 'true'
  process.env.AI_SHARED_DAILY_CALLS = '1'
  t.after(() => {
    if (prevBedrock === undefined) delete process.env.ENABLE_BEDROCK
    else process.env.ENABLE_BEDROCK = prevBedrock
    if (prevShared === undefined) delete process.env.AI_SHARED_DAILY_CALLS
    else process.env.AI_SHARED_DAILY_CALLS = prevShared
  })
  const { browser, store } = await studio(t, async () =>
    JSON.stringify({ text: 'Checked **the supplied rows** for you.', edits: [] }),
  )
  const call = browser()
  await call('/session')
  await call('/account/signup', { name: 'Dev', email: 'dev@example.org', password: 'correct-horse-battery' })
  const base: Project = await call('/projects', { title: 'Dev', resume: sample })
  const copy1 = store.create(store.db.prepare('SELECT id FROM users').get()!.id as string, 'Fern Bank · Payments', sample, { originalId: base.id })
  const owner = store.db.prepare('SELECT id FROM users').get()!.id as string
  const copy2 = store.create(owner, 'Fern Bank · Payments', sample, { originalId: base.id })
  const copy3 = store.create(owner, 'Fern Bank · Payments', sample, { originalId: base.id })
  assert.equal(copy1.title, 'Fern Bank · Payments')
  assert.equal(copy2.title, 'Fern Bank (2) · Payments')
  assert.equal(copy3.title, 'Fern Bank (3) · Payments')

  const clarified: Project = await call('/projects/' + base.id, {
    type: 'chat',
    ai: true,
    direct: true,
    version: 1,
    revision: 0,
    turnId: randomUUID(),
    thread: base.threads[0].id,
    allowImages: false,
    text: 'Looks good, apply it to the second version only.',
  })
  assert.equal(clarified.version, 1)
  assert.equal(clarified.threads[0].messages.at(-1)?.chooseDestination, true)
  assert.equal(clarified.threads[0].messages.at(-1)?.provider, undefined)

  const ok: Project = await call('/projects/' + base.id, {
    type: 'chat',
    ai: true,
    direct: true,
    version: 1,
    revision: clarified.threads[0].revision,
    turnId: randomUUID(),
    thread: base.threads[0].id,
    allowImages: false,
    text: 'How strong is my summary?',
  })
  assert.equal(ok.threads[0].messages.at(-1)?.text, 'Checked your résumé for you.')
  assert.equal(ok.threads[0].messages.at(-1)?.provider, 'kimi')

  const limited = await call('/projects/' + base.id, {
    type: 'chat',
    ai: true,
    direct: true,
    version: 1,
    revision: ok.threads[0].revision,
    turnId: randomUUID(),
    thread: base.threads[0].id,
    allowImages: false,
    text: 'Any other tips?',
  }, 429)
  assert.match(limited.error, /shared daily AI limit/i)
})
