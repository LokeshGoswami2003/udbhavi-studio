import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { buildApp } from '../server/app.ts'
import {fixture,login} from './authFixture.ts'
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
  const {app,store,dispose}=await fixture(model)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async()=>{await server[Symbol.asyncDispose]();await dispose()})
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api'
  async function browser() {
    let cookie = await login(url)
    const revisions=new Map<string,number>()
    return async (path: string, body?: object, status = 200, origin?: string) => {
      if(body && 'type' in body) body={rowRevision:revisions.get(path),...body,...(body.type==='chat' && !('turnId' in body) ? {turnId:randomUUID()}: {})}
      const res = await fetch(url + path, {
        method: body ? 'POST' : 'GET',
        headers: { cookie, 'Content-Type': 'application/json', ...(origin ? { origin } : {}) },
        body: JSON.stringify(body),
      })
      cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie
      const data = await res.json()
      assert.equal(res.status, status, JSON.stringify(data).slice(0, 140))
      if(data.id && data.rowRevision) revisions.set("/projects/"+data.id,data.rowRevision)
      return data
    }
  }
  return { browser, store,url }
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
  const user = await browser()
  await user('/session')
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
  assert.equal((await store.pool.query('SELECT count FROM studio.usage')).rows[0].count,2)
  assert.equal((await store.pool.query('SELECT count FROM studio.daily_attempts')).rows[0].count,3)
  await store.pool.query('UPDATE studio.usage SET count=10')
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
  const user = await browser(), other = await browser()
  await user('/session')
  await other('/session')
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
  const user = await browser(),
    other = await browser()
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
  const archive=await user('/account/export')
  assert.equal(archive.projects.length,1)
  assert.equal(archive.versions.length,3)
  assert.deepEqual(Object.keys(archive.account).sort(),['email','name'])
  assert.notEqual((await other('/session')).account.email,archive.account.email)
  await user('/account/logout',{})
  await user(path,undefined,401)
  assert.equal((await user('/session')).account,null)
  assert.equal((await store.pool.query('SELECT FROM studio.owners')).rowCount,2)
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

test('a stale writer cannot overwrite a new chat at the same document version',async t=>{
  const {browser}=await studio(t)
  const user=await browser()
  const original=await user('/projects',{title:'Example',resume:sample})
  const path='/projects/'+original.id
  const saved=await user(path,{type:'thread',version:1})
  await user(path,{type:'save',resume:sample,version:1,rowRevision:1},409)
  assert.deepEqual(await user(path),saved)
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
  const {store,url}=await studio(t,async()=>{throw new Error('unexpected model call')})
  const cookie=await login(url)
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
      thread: base.threads[0].id, rowRevision:base.rowRevision,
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
  assert.equal((await store.pool.query('SELECT FROM studio.usage')).rowCount,0)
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
  const call = await browser()
  await call('/session')
  const base: Project = await call('/projects', { title: 'Dev', resume: sample })
  const {owner,token}=(await store.pool.query('SELECT o.id AS owner,s.id AS token FROM studio.owners o JOIN studio_session s ON s."userId"=o.auth_user_id')).rows[0]
  const copy=()=>store.create(owner,'Fern Bank · Payments',sample,{originalId:base.id},{token,source:base})
  const copy1=await copy(),copy2=await copy(),copy3=await copy()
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
