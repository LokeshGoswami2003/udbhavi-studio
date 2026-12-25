import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { buildApp } from '../server/app.ts'
import { parseProposal, localEdit } from '../server/assistant.ts'
import { renderPDF } from '../server/pdf.ts'
import { sample, templates, demoEdit, type Project } from '../shared/resume.ts'
import type { AddressInfo } from 'node:net'

test('keeps accounts, versions and chats separate and checks stale writes', async (t) => {
  const { app, store } = buildApp(':memory:')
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
  const user = browser(),
    other = browser()
  const session = await user('/session')
  const path = '/projects/' + session.projects[0].id
  const first: Project = await user(path)
  const cmd = { type: 'reply', index: 1, thread: first.threads[0].id, accept: true, version: 1 }
  await other('/session')
  await other(path, undefined, 404)
  await other(path + '/history', undefined, 404)
  await other(path, cmd, 404)
  await user(path, cmd, 403, 'https://example.org')
  const edited: Project = await user(path, cmd)
  assert.equal(edited.version, 2)
  assert.equal(edited.resume.summary, demoEdit.change!.value)
  assert.deepEqual(edited.resume.experience, sample.experience)
  await user(path, cmd, 409)
  await user(
    path,
    { type: 'chat', version: 2, thread: cmd.thread, text: 'Rewrite that', ai: true, pages: 1 },
    403,
  )
  const restored: Project = await user(path, { type: 'restore', target: 1, version: 2 })
  assert.deepEqual(restored.resume, sample)
  assert.equal((await user(path + '/history')).length, 3)
  const account = { name: 'Tester', email: 'tester@example.com', password: 'fictional-test-only' }
  await user('/account/signup', account)
  assert.equal((await user('/session')).account.name, 'Tester')
  await user('/account/logout', {})
  await user(path, undefined, 401)
  await user('/session')
  await user('/account/login', { ...account, password: 'incorrect test' }, 401)
  await user('/account/login', account)
  assert.equal((await user(path)).version, 3)
  const owner = String(store.db.prepare('SELECT id FROM users WHERE email=?').get(account.email)?.id)
  for (let i = 0; i < 10; i++) store.reserve(owner)
  assert.throws(() => store.reserve(owner), /limit reached/)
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
    experience: [...sample.experience, ...sample.experience],
  })
  assert.match(extended.toString('binary'), /\/Count [2-9]\b/)
})
