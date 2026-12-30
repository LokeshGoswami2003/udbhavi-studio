import { disposable } from './disposable.ts'
import { openPostgres } from '../server/postgres.ts'
import { test as base, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { buildApp, clientFiles } from '../server/app.ts'
import { once } from 'node:events'
import { zipSync, strToU8 } from 'fflate'
import type { AddressInfo } from 'node:net'

import {randomBytes} from 'node:crypto'
const inbox = new Map<string,string>()
const test = base.extend({
  baseURL: async ({}, use) => {
    process.env.ENABLE_BEDROCK = 'false'
    delete process.env.PUBLIC_ORIGIN
    process.env.BETTER_AUTH_SECRET=randomBytes(32).toString('hex')
    const db = await disposable(true)
    const {app,store}=buildApp(openPostgres(db.url),false,undefined,async(email,code)=>{inbox.set(email,code)})
    app.use(clientFiles())
    const server = app.listen(0, '127.0.0.1')
    try {
      await once(server, 'listening')
      await use('http://127.0.0.1:' + (server.address() as AddressInfo).port)
    } finally {
      await server[Symbol.asyncDispose]()
      await store.close()
      await db?.drop()
    }
  },
  page: async ({ page }, use, info) => {
    if (!info.title.startsWith('Sign-in gate')) {
      const email='example@example.org'
      expect((await page.request.post('/api/auth/code',{data:{email}})).ok()).toBeTruthy()
      expect((await page.request.post('/api/auth/verify',{data:{email,otp:inbox.get(email)}})).ok()).toBeTruthy()
    }
    const errors: string[] = []
    page.on('response', (response) => {
      if (response.status() < 400) return
      const path = new URL(response.url()).pathname
      if (!path.startsWith('/api/')) return
      const route = path.replace(/\/projects\/[^/]+/, '/projects/:id')
      errors.push(`${response.request().method()} ${route} ${response.status()}`)
    })
    await use(page)
    if (info.status !== info.expectedStatus && errors.length) console.log(errors.join('\n'))
  },
})

async function openAdvancedEditor(page: Page) {
  await page.getByTitle('Résumé actions', { exact: true }).click()
  const menu = page.getByRole('dialog', { name: 'Manage résumé' })
  const edit = menu.getByRole('button', { name: 'Edit résumé data (JSON)' })
  await expect(edit).toBeHidden()
  await menu.getByText('Advanced', { exact: true }).click()
  await edit.click()
  await expect(menu).toHaveCount(0)
  await expect(page.getByLabel('Résumé data (JSON)')).toBeVisible()
}

test('only fingerprinted build assets get immutable caching', async ({ request }) => {
  const html = await request.get('/')
  expect(html.ok()).toBeTruthy()
  expect(html.headers()['cache-control']).not.toContain('immutable')
  const assets = [...(await html.text()).matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)]
  expect(assets.length).toBeGreaterThan(0)
  for (const [, path] of assets) {
    const asset = await request.get(path)
    expect(asset.ok()).toBeTruthy()
    expect(asset.headers()['cache-control']).toContain('immutable')
  }
  const icon = await request.get('/mark.svg')
  expect(icon.headers()['cache-control']).not.toContain('immutable')
  const session = await request.get('/api/session')
  expect(session.headers()['cache-control']).toBe('no-store')
})

test('the résumé menu keeps backups and the advanced editor off the main tabs', async ({ page }, info) => {
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  const menu = page.getByTitle('Résumé menu', { exact: true })
  const dialog = page.getByRole('dialog')
  await page.goto('/')
  await expect(page.locator('.file-hint')).toContainText('PDF, Word, text or a Studio backup')
  await expect(page.locator('body')).not.toContainText(/JSON|Bedrock|K3\.1/)
  await button('Explore sample').click()
  await expect(page.getByRole('navigation').getByRole('tab', { selected: true })).toHaveText('Chat')
  await expect(page.getByRole('navigation').getByRole('tab')).toHaveText(['Chat', 'Edit'])
  await expect(page.getByRole('button', { name: 'Source' })).toHaveCount(0)
  await button('Discard').click()
  await expect(button('Auto-save')).toBeVisible()
  await button('Auto-save').click()
  await expect(button('Ask first')).toBeVisible()
  await page.reload()
  await expect(button('Ask first')).toBeVisible()
  await menu.click()
  await expect(dialog.getByRole('searchbox')).toBeFocused()
  await expect(dialog.getByText('Advanced')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await button('Résumé actions').click()
  await expect(dialog.getByText('Advanced', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/JSON/)).toBeHidden()
  await page.screenshot({ path: info.outputPath('resume-menu.png') })
  await button('Close').click()
  await button('Export').click()
  const word = page.waitForEvent('download')
  await button('Download as Word').click()
  expect((await word).suggestedFilename()).toMatch(/\.docx$/)
  await button('Export').click()
  const backup = page.waitForEvent('download')
  await button('Download a backup').click()
  const file = await backup
  expect(file.suggestedFilename()).toMatch(/\.json$/)
  const buffer = await readFile(await file.path())
  const saved = JSON.parse(buffer.toString())
  expect(saved.name).toBe('Maya Chen')
  expect(saved.threads).toBeUndefined()
  await expect(dialog).toHaveCount(0)

  await page.setViewportSize({ width: 360, height: 740 })
  await button('Preview').click()
  await openAdvancedEditor(page)
  const data = page.getByLabel('Résumé data (JSON)')
  expect(JSON.parse(await data.inputValue())).toEqual(saved)
  await data.fill('{')
  await menu.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Save or cancel your edits first.')).toBeVisible()
  await expect(data).toHaveValue('{')
  await data.fill(JSON.stringify(saved))
  await button('Cancel').click()
  await page.locator('input[type=file]').setInputFiles({ name: 'Restored.json', mimeType: 'application/json', buffer })
  await expect(dialog).toContainText('This backup includes your résumé text')
  await button('Save résumé').click()
  await expect(button('Restored')).toBeVisible()
  await openAdvancedEditor(page)
  expect(JSON.parse(await data.inputValue())).toEqual(saved)
})
test('review, PDF export, restore, new chat and project import', async ({ page }, info) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore sample' }).click()
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 10000 })
  await page.screenshot({ path: info.outputPath('studio.png') })
  await expect(page.locator('canvas')).toHaveCount(1)
  await button('Compare').click()
  await expect(page.locator('.old')).toContainText('experience working')
  await button('Apply change').click()
  await expect(page.getByText('Applied', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText('Applied', { exact: true })).toBeVisible()
  const wait = page.waitForEvent('download')
  await button('Export').click()
  await button('Export PDF').click()
  const download = await wait
  const data = await readFile(await download.path())
  expect(data.subarray(0, 5).toString()).toBe('%PDF-')
  await page.getByTitle('Past versions').click()
  await button('Restore').click()
  await button('Edit').click()
  await expect(page.getByRole('textbox', { name: 'Summary', exact: true })).toHaveValue(
    /experience working/,
  )
  await button('Cancel').click()
  await page.getByTitle('New chat').click()
  await button('Chat tools').click()
  await button('Check spacing & fit').click()
  await expect(page.getByText(/fits on one A4 page/)).toBeVisible()
  await page.getByLabel('Message', { exact: true }).fill('Set title to Lead Designer')
  await page.getByTitle('Send message').click()
  await expect(page.getByText('Applied', { exact: true })).toBeVisible()
  await button('Edit').click()
  await expect(page.getByLabel('Professional title')).toHaveValue('Lead Designer')
  await button('Cancel').click()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'Application.pdf', mimeType: 'application/pdf', buffer: data })
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog').getByLabel('Name', { exact: true })).toHaveValue('Maya Chen')
  await expect(page.getByRole('dialog').locator('.fields summary').first()).toHaveText(
    'Senior Product Designer',
  )
  await page.getByRole('dialog').locator('.fields summary').first().click()
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Dates' })).toHaveValue(
    '2022 – Present',
  )
  await expect(page.getByRole('dialog').getByRole('textbox', { name: /Details · one/ })).toHaveValue(
    /project creation by 28%\./,
  )
  await expect(page.getByRole('dialog').getByRole('textbox', { name: /Contact details/ })).toHaveValue(
    /maya\.example\.com/,
  )
  await button('Save résumé').click()
  await expect(button('Application')).toBeVisible()
})
test('phone preview, template switch, manual save and reload', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore sample' }).click()
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  await expect(button('Apply change')).toBeVisible()
  await page.screenshot({ path: info.outputPath('phone.png') })
  await button('Preview').click()
  await expect(page.locator('canvas').first()).toBeVisible()
  await page.screenshot({ path: info.outputPath('phone-preview.png') })
  await page.setViewportSize({ width: 360, height: 740 })
  await expect(page.getByTitle('Actual size')).toBeVisible()
  await expect
    .poll(() => page.locator('.toolbar').evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1)
  await page.screenshot({ path: info.outputPath('narrow-preview.png') })
  await button('Editorial').click()
  await page.getByRole('button', { name: /Modern/ }).click()
  await button('Use template').click()
  await expect(button('Modern')).toBeVisible()
  await button('Editor').click()
  await button('Edit').click()
  await page.getByLabel('Name', { exact: true }).fill('New Name')
  await button('Save changes').click()
  // Save is disabled during the request too. Discard becomes Cancel after the server confirms.
  await expect(button('Cancel')).toBeEnabled()
  await expect(button('Save changes')).toBeDisabled()
  await page.reload()
  await button('Edit').click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('New Name')
})

test('a member can review the sample and DOCX can be reviewed before saving', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore sample' }).click()
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  await expect(page.getByText('Reviewing changes', { exact: true })).toBeVisible({ timeout: 20000 })
  await expect(button('Account')).toHaveText('E')
  await expect(button('Product Designer')).toBeVisible()
  const xml =
    '<w:document xmlns:w="urn:example"><w:body>' +
    [
      'Aria Example',
      'Engineer',
      'aria@example.com',
      'Summary',
      'Focused on reliable releases.',
      'Skills',
      'Node, SQL',
    ]
      .map((line) => '<w:p><w:r><w:t>' + line + '</w:t></w:r></w:p>')
      .join('') +
    '</w:body></w:document>'
  const file = Buffer.from(zipSync({ 'word/document.xml': strToU8(xml) }))
  await page.locator('input[type=file]').setInputFiles({
    name: 'Master.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: file,
  })
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('textbox', { name: 'Skills' })).toHaveValue('Node, SQL')
  await dialog.getByRole('button', { name: 'Save résumé' }).click()
  await expect(button('Master')).toBeVisible()
  await button('Edit').click()
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Aria Example')
})

test('onboarding, role-specific recommendations, guided missing answers and layout review', async ({
  page,
}, info) => {
  await page.goto('/')
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  await expect(button('Explore sample')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: info.outputPath('welcome.png') })
  await page.getByRole('button', { name: /Start from scratch/ }).click()
  await page.getByLabel('Your name').fill('Taylor Example')
  await page.getByLabel('Target role').fill('Graphic designer')
  await button('Student or just starting out').click()
  await expect(page.locator('.suggested b')).toHaveText('Studio')
  await button('Change').click()
  await expect(page.locator('.tile')).toHaveCount(12)
  await page
    .locator('.tile img')
    .evaluateAll((images) => Promise.all(images.map((i) => (i as HTMLImageElement).decode())))
  await page.screenshot({ path: info.outputPath('templates.png') })
  await page.getByText('Filter layouts', { exact: true }).click()
  await button('Creative').click()
  await page.getByLabel('Search templates').fill('graphic')
  await expect(page.locator('.tile')).toHaveCount(1)
  await page.locator('.tile').first().click()
  await button('Continue').click()
  await expect(page.getByLabel('Your name')).toHaveValue('Taylor Example')
  await button('Fill in a form').click()
  await expect(button('Studio')).toBeVisible()
  await page.getByLabel('Contact details').fill('taylor@example.com')
  await button('Save & continue').click()
  await expect(page.getByText('Where did you study?')).toBeVisible()
  await button('Skip for now').click()
  await page.getByRole('textbox', { name: 'Project', exact: true }).fill('Brand identity')
  await button('Save & continue').click()
  await expect(page.getByText('What else should we include for Brand identity?')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Project', exact: true })).toHaveCount(0)
  await page.getByLabel('What you did').fill('Created a print identity for a community library.')
  await button('Save & continue').click()
  await expect(page.getByText('Which skills do you use?')).toBeVisible()
  await button('Close').click()
  await page.getByTitle('Spacing & fit').click()
  await expect(page.locator('progress')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await button('Auto-save').click()
  await page.getByLabel('Message', { exact: true }).fill('Use teal headings')
  await page.getByTitle('Send message').click()
  await expect(page.locator('.rewrite')).toContainText('Teal')
  await expect(page.locator('.impact')).toContainText('1 page')
  await button('Apply change').click()
  await expect(page.getByText('Applied', { exact: true })).toBeVisible()
  await page.reload()
  await button('Edit').click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Taylor Example')
  await expect(page.locator('summary').first()).toHaveText('Brand identity')
})
test('import groups undated project links, internship and certificates', async ({ page }) => {
  await page.goto('/')
  const input =
    'Taylor Example\nDeveloper\ntaylor@example.com\nProject Experience\nStudent portal | GitHub\n- Built an accessible search interface.\nTown map | Demo\n- Designed a neighborhood map.\nInternship\nDeveloper Jan 2024 - May 2024\nExample organization\nCertificates\nDesign course'
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'Example.txt', mimeType: 'text/plain', buffer: Buffer.from(input) })
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.fields section details > summary')).toHaveText([
    'Developer',
    'Student portal',
    'Town map',
  ])
  await expect(dialog.locator('.certificate-links')).toHaveCount(1)
  await expect(dialog.getByRole('textbox', { name: 'Awards & certifications' })).toHaveValue(
    'Design course',
  )
  await dialog.getByRole('button', { name: 'Save résumé' }).click()
  await page.getByRole('button', { name: 'Review my résumé' }).click()
  const question = page.getByRole('region', { name: 'Current coaching question' })
  await expect(question).toContainText('Developer')
  await expect(question).toContainText('Example organization')
  await page.getByRole('button', { name: 'Chat tools', exact: true }).click()
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await page.getByRole('button', { name: 'Chat tools', exact: true }).click()
  await page.getByRole('button', { name: 'Fill gaps', exact: true }).click()
  await expect(
    page
      .getByText('Where did you study?')
      .or(page.getByText('What else should we include for Developer?')),
  ).toBeVisible()
})
test('desktop fit, selection, resizable split, multi-step preview, exact export and undo', async ({
  page,
}) => {
  const previews: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/preview')) previews.push(req.postDataJSON().summary)
  })
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/')
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  await button('Explore sample').click()
  const pdf = page.locator('.paper-area')
  const fits = () =>
    page.evaluate(() => {
      const pane = document.querySelector('.paper-area')!
      const paper = document.querySelector('.paper')!.getBoundingClientRect()
      const bounds = pane.getBoundingClientRect()
      return (
        document.documentElement.scrollHeight <= innerHeight &&
        document.documentElement.scrollWidth <= innerWidth &&
        paper.top >= bounds.top &&
        paper.bottom <= bounds.bottom &&
        pane.scrollHeight <= pane.clientHeight + 1
      )
    })
  await expect(pdf.locator('.modified').first()).toBeVisible({ timeout: 15000 })
  for (const [width, height] of [
    [1024, 640],
    [1280, 720],
    [1920, 1080],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    await expect.poll(fits).toBe(true)
  }
  await button('Fit to width').click()
  await expect.poll(() => pdf.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  const before = (await page.locator('aside').boundingBox())!.width
  await page.getByRole('separator').press('ArrowRight')
  await expect
    .poll(async () => (await page.locator('aside').boundingBox())!.width)
    .toBeGreaterThan(before)
  await button('Fit page').click()
  await expect.poll(fits).toBe(true)
  await button('Full preview').click()
  await expect.poll(fits).toBe(true)
  await page.keyboard.press('Escape')
  await page.getByTitle('Compare PDFs').click()
  await expect(pdf).toContainText('experience working')
  const compared = previews.length
  await page.getByTitle('Compare PDFs').click()
  await expect(pdf).toContainText('experience building')
  await expect(pdf).toHaveAttribute('aria-busy', 'false')
  expect(previews).toHaveLength(compared)
  await page.getByTitle('Compare PDFs').click()
  await expect(pdf).toContainText('experience working')
  await expect(pdf.locator('.modified')).toHaveCount(0)
  await page.getByTitle('Compare PDFs').click()
  await expect(pdf.locator('.modified').first()).toBeVisible()
  expect(previews).toHaveLength(compared)
  await pdf
    .locator('span')
    .filter({ hasText: 'Maya Chen' })
    .first()
    .dblclick({ position: { x: 10, y: 9 } })
  await expect(button('Ask about selection')).toBeVisible()
  await button('Ask about selection').click()
  await expect(page.locator('.selection')).toContainText('Maya')
  await button('Remove selection').click()
  await page.getByLabel('Message', { exact: true }).fill('Set title to UX Engineer')
  const response = page.waitForResponse((r) => r.url().endsWith('/api/preview') && r.status() === 200)
  await button('Send message').click()
  const rendered = await (await response).body()
  await expect(pdf).toContainText('UX Engineer')
  await expect(pdf).toContainText('experience building')
  await expect(page.locator('.patch')).not.toContainText('{"name"')
  await expect(button('Apply change')).toHaveCount(1)
  const downloaded = page.waitForEvent('download')
  await button('Export').click()
  await button('Export revised PDF').click()
  const file = await downloaded
  expect((await readFile(await file.path())).equals(rendered)).toBe(true)
  await button('Apply change').click()
  await button('Undo').click()
  await expect(pdf).toContainText('experience working')
  await expect(pdf).not.toContainText('UX Engineer')
})

test('manage chats on mobile, return to the last conversation and keep the saved résumé', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/')
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const input = page.getByLabel('Message', { exact: true })
  await button('Explore sample').click()
  await button('New chat').click()
  await expect(button('Apply change')).toHaveCount(0)
  await button('All chats').click()
  await dialog.getByRole('group', { name: 'New chat' }).getByTitle('Rename chat').click()
  await page.getByLabel('Chat name').fill('Application notes')
  await button('Save name').click()
  await button('Application notes').click()
  await input.fill('Set title to Lead Designer')
  await page.getByTitle('Send message').click()
  await expect(page.getByText('Applied', { exact: true })).toBeVisible()
  await input.fill('Remember this draft')
  await button('All chats').click()
  await expect(dialog.getByRole('group', { name: 'Application notes' })).toContainText('Draft')
  await page.screenshot({ path: info.outputPath('chat-list.png') })
  await expect
    .poll(() => dialog.evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBeLessThanOrEqual(1)
  await page.getByLabel('Search chats').fill('design systems work')
  await expect(button('Application notes')).toHaveCount(0)
  await button('Refine summary').click()
  await expect(input).toHaveValue('')
  await button('All chats').click()
  await button('Application notes').click()
  await expect(input).toHaveValue('Remember this draft')
  await button('All chats').click()
  await button('Refine summary').click()
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await button('All chats').click()
  await expect(button('Refine summary')).toHaveAttribute('aria-current', 'true')
  const selected = dialog.getByRole('group', { name: 'Refine summary' })
  await selected.getByTitle('Delete chat').click()
  await expect(dialog).toContainText('past versions')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await selected.getByTitle('Delete chat').click()
  await dialog.getByRole('button', { name: 'Delete chat' }).click()
  await expect(selected).toHaveCount(0)
  await expect(button('Application notes')).toHaveAttribute('aria-current', 'true')
  await button('Application notes').click()
  await button('Edit').click()
  await expect(page.getByLabel('Professional title')).toHaveValue('Lead Designer')
})

test('reverting changes clears dirty state and a mobile error leaves navigation usable', async ({
  page,
}, info) => {
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  await page.goto('/')
  await button('Explore sample').click()
  await openAdvancedEditor(page)
  const source = page.getByRole('textbox', { name: 'Résumé data (JSON)' })
  const original = JSON.parse(await source.inputValue())
  await expect(source).toHaveAttribute('wrap', 'soft')
  await button('Wrap lines').click()
  await expect(source).toHaveAttribute('wrap', 'off')
  await expect(button('Save changes')).toBeDisabled()
  await source.fill('{')
  await expect(page.getByRole('alert')).toBeVisible()
  await source.fill(JSON.stringify(Object.fromEntries(Object.entries(original).reverse())))
  await expect(button('Save changes')).toBeDisabled()
  await page.setViewportSize({ width: 360, height: 740 })
  await button('Edit').click()
  await expect(button('Edit')).toHaveAttribute('aria-selected', 'true')
  const summary = page.getByRole('textbox', { name: 'Summary', exact: true })
  await expect(summary).toHaveCSS('font-size', '16px')
  await summary.fill('A different summary.')
  await button('Chat').click()
  await expect(page.getByRole('alert')).toContainText('Save or cancel')
  await page.screenshot({ path: info.outputPath('inline-alert.png') })
  expect((await page.locator('header .project').boundingBox())!.height).toBeGreaterThanOrEqual(40)
  await button('Preview').click()
  expect((await page.locator('.status .layout-link').boundingBox())!.height).toBeGreaterThanOrEqual(40)
  await button('Editor').click()
  await button('Dismiss message').click()
  await expect(page.getByRole('alert')).not.toBeVisible()
  await summary.fill(original.summary)
  await expect(button('Save changes')).toBeDisabled()
  await button('Chat').click()
  await expect(button('Chat')).toHaveAttribute('aria-selected', 'true')
})

test('source validates before save and long résumés navigate within the viewer', async ({ page }) => {
  await page.goto('/')
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  await button('Explore sample').click()
  await button('Discard').click()
  await expect(page.getByText('Discarded', { exact: true })).toBeVisible()
  await openAdvancedEditor(page)
  const source = page.getByRole('textbox', { name: 'Résumé data (JSON)' })
  const base = JSON.parse(await source.inputValue())
  await source.fill('{')
  await expect(page.getByRole('alert')).toContainText('last valid PDF')
  await expect(button('Save changes')).toBeDisabled()
  await expect(button('Export')).toBeDisabled()
  base.name = 'Taylor Example'
  base.experience = Array.from({ length: 12 }, (_, i) => ({
    ...base.experience[i % 3],
    title: 'Job ' + i,
    details:
      base.experience[0].details +
      '\nWorked across multiple product lines and designed long-term research plans.',
  }))
  await source.fill(JSON.stringify(base, null, 2))
  await expect(page.locator('.paper').first()).toContainText('Taylor Example')
  await expect(button('Next page')).toBeEnabled()
  await page.locator('.paper-area').evaluate((el) => window.getSelection()!.selectAllChildren(el))
  await expect(page.locator('.quote-limit')).toContainText('Select up to')
  await expect(button('Ask about selection')).toHaveCount(0)
  await page.evaluate(() => window.getSelection()!.removeAllRanges())
  await expect(page.locator('.quote-limit')).toHaveCount(0)
  await button('Continue to page 2').click()
  await expect(page.locator('.page-info')).toContainText('Page 2')
  await button('Previous page').click()
  await expect(page.locator('.page-info')).toContainText('Page 1')
  await page.setViewportSize({ width: 360, height: 780 })
  await button('Preview').click()
  await expect(button('Zoom in')).toBeInViewport()
  const width = (await page.locator('.paper').first().boundingBox())!.width
  await button('Zoom in').click()
  await expect
    .poll(async () => (await page.locator('.paper').first().boundingBox())!.width)
    .toBeGreaterThan(width)
  await page.setViewportSize({ width: 768, height: 1024 })
  await expect(source).toBeVisible()
  expect(JSON.parse(await source.inputValue()).name).toBe('Taylor Example')
  await source.press('Control+s')
  await expect(page.locator('.saved')).not.toHaveText('Unsaved edits')
  await expect(button('Save changes')).toBeDisabled()
  await page.reload()
  await expect(page.locator('.paper').first()).toContainText('Taylor Example')
})

test('the selected design and draft survive provider retry, review and reload', async ({
  page,
}, info) => {
  // Keep CI offline. The local server refuses provider calls in these tests.
  await page.route('**/api/session*', async (route) => {
    const response = await route.fetch()
    const session = await response.json()
    await route.fulfill({ response, json: { ...session, bedrock: true } })
  })
  const text = 'Taylor Example. Built analytics dashboards in SQL.'
  let calls = 0
  await page.route('**/api/draft', async (route) => {
    const body = route.request().postDataJSON()
    expect(body.text).toBe(text)
    expect(body.mode).toBe('draft')
    expect(body.resume).toMatchObject({
      template: 'Blueprint',
      role: 'Data engineer',
      name: 'Taylor Example',
      earlyCareer: false,
    })
    calls++
    if (calls === 1) return route.fulfill({ status: 503, json: { error: 'Try again' } })
    await route.fulfill({
      json: {
        resume: {
          ...body.resume, name: 'Taylor Example', skills: 'SQL',
          contact: 'taylor@example.com | 555 010 1234 | Austin, TX | https://github.com/taylor-example',
          projects: [{ title: 'Analytics dashboards', subtitle: 'SQL', dates: '', details: '' }],
        },
        text: 'Which dashboards did you build?',
        layout: { pages: 1 },
      },
    })
  })
  await page.goto('/')
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  await page.getByRole('button', { name: /Browse templates/ }).click()
  await page.getByRole('button', { name: /^Blueprint ·/ }).click()
  await button('Continue').click()
  await page.getByLabel('Your name').fill('Taylor Example')
  await page.getByLabel('Target role').fill('Data engineer')
  await button('Experienced').click()
  await button('Start from rough notes').click()
  await page.getByLabel('Background and goals').fill(text)
  await expect(page.getByLabel('Background and goals')).toHaveValue(text, { timeout: 20000 })
  expect(calls).toBe(0)
  await button('Write my first draft').click()
  await expect(page.getByRole('alert')).toHaveText('Try again')
  const review = page.getByRole('dialog')
  await page.route('**/api/preview', async (route) => {
    await expect(review.locator('.draft-paper[aria-busy="true"] .paper-skeleton')).toBeVisible()
    await page.screenshot({ path: info.outputPath('draft-loading.png') })
    await route.continue()
  }, { times: 1 })
  await button('Write my first draft').click()
  await expect(review.getByLabel('Blueprint draft page 1')).toBeVisible({ timeout: 15000 })
  await expect(review.locator('.draft-placeholder')).toHaveCount(0)
  const contact = page.getByRole('textbox', { name: 'Contact details', exact: true })
  const checkContact = async () => {
    await expect(contact).toHaveValue(/\nhttps:\/\/github.com\/taylor-example$/)
    expect(await contact.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1)
  }
  await checkContact()
  await button('Your notes').click()
  await expect(review.locator('pre')).toHaveText(text)
  await button('PDF preview').click()
  const preview = page.waitForResponse(
    (r) => r.url().endsWith('/api/preview') && r.request().postDataJSON().name === 'Taylor Example II',
  )
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Taylor Example II')
  expect((await preview).status()).toBe(200)
  await expect(review.getByLabel('Blueprint draft page 1')).toBeVisible({ timeout: 15000 })
  await expect(review.locator('.draft-paper')).toHaveAttribute('aria-busy', 'false')
  await page.screenshot({ path: info.outputPath('draft.png') })
  await button('Save résumé').click()
  await expect(page.getByRole('log')).toContainText('Which dashboards did you build?')
  await expect(button('Local coach')).toHaveCount(0)
  await button('Chat tools').click()
  await expect(button('Chat settings')).toBeVisible()
  await page.reload()
  await button('Chat tools').click()
  await expect(button('Chat settings')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button('Blueprint')).toBeVisible()
  await expect(page.locator('.paper')).toContainText('Taylor Example II')
  await button('Export').click()
  await button('Check text & order').click()
  await expect(page.getByRole('dialog', { name: 'Check text & order' })).toBeVisible()
  await page.keyboard.press('Escape')
  await button('Edit').click()
  await checkContact()
  expect(calls).toBe(2)
})

test('direct chat updates the PDF, survives reload, undoes and saves formatting', async ({
  page,
}, info) => {
  await page.goto('/')
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  await button('Explore sample').click()
  await button('Discard').click()
  await expect(button('Auto-save')).toBeEnabled()
  const input = page.getByLabel('Message', { exact: true })
  await input.fill('Set title to Platform Lead and add skills Rust')
  // A cold sample preview may still be rendering when the edit is saved.
  const editedPreview = page.waitForResponse(
    (r) => r.url().endsWith('/api/preview') && r.request().postDataJSON().role === 'Platform Lead',
    { timeout: 15000 },
  )
  await input.press('Enter')
  expect((await editedPreview).status()).toBe(200)
  const pdf = page.locator('.paper-area')
  await expect(pdf).toContainText('Platform Lead')
  await expect(pdf).toContainText('Rust')
  await expect(button('Apply change')).toHaveCount(0)
  await page.reload()
  await expect(pdf).toContainText('Platform Lead')
  await button('Undo').click()
  await expect(page.getByText('Undone', { exact: true })).toBeVisible()
  await expect(pdf).toContainText('Senior Product Designer')
  await expect(pdf).not.toContainText('Platform Lead')
  await page.getByTitle('Résumé formatting').click()
  await expect(page.getByLabel('Editorial draft page 1')).toBeVisible({ timeout: 15000 })
  await button('Cobalt').click()
  await page.getByLabel('Contact icons').selectOption('Hide')
  const preview = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/preview') && response.request().postDataJSON().headings === 'Plain',
  )
  await page.getByLabel('Section headings').selectOption('Plain')
  const data = (await preview).request().postDataJSON()
  expect(data).toMatchObject({
    template: 'Editorial',
    accent: 'Cobalt',
    icons: 'Hide',
    headings: 'Plain',
  })
  await expect(page.locator('.format-review .draft-paper')).toHaveAttribute('aria-busy', 'false', {
    timeout: 10000,
  })
  await page.screenshot({ path: info.outputPath('formatting.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await button('PDF preview').click()
  await expect(page.getByLabel('Editorial draft page 1')).toBeVisible()
  await page.screenshot({ path: info.outputPath('phone-formatting.png') })
  await button('Settings').click()
  await button('Move Skills up').click()
  await button('Save formatting').click()
  await page.setViewportSize({ width: 1440, height: 900 })
  await openAdvancedEditor(page)
  const source = JSON.parse(await page.getByLabel('Résumé data (JSON)').inputValue())
  expect(source).toMatchObject({ accent: 'Cobalt', icons: 'Hide', headings: 'Plain' })
  expect(source.order.indexOf('skills')).toBeLessThan(source.order.indexOf('education'))
})

test('a thin résumé can add evidence and edit a long line without changing other bullets', async ({
  page,
}) => {
  await page.goto('/')
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  const line =
    'Reviewed service logs and deployment histories with operators at two city yards and traced unavailable departures to stale schedules in the dispatch interface, then documented a recovery procedure for support.'
  const resume = {
    template: 'Blueprint',
    compact: false,
    name: 'Taylor Example',
    role: 'Developer',
    contact: 't@example.com',
    summary: '',
    experience: [],
    skills: 'Python',
    education: [],
    projects: [{ title: 'Dispatch', subtitle: 'Python', dates: '2025', details: line }],
  }
  await page.locator('input[type=file]').setInputFiles({
    name: 'Dispatch.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(resume)),
  })
  await button('Save résumé').click()
  await button('Chat tools').click()
  await button('Add detail').click()
  const next = 'Built a test case for late schedule changes.'
  await page.getByLabel('New bullet for Dispatch').fill(next)
  await button('Add bullet').click()
  await expect(page.locator('.paper-area')).toContainText('late schedule changes')
  await page.getByTitle('Spacing & fit').click()
  await expect(page.getByLabel('“Dispatch”, bullet 1')).toHaveValue(line)
  const edited =
    'Traced unavailable departures to stale schedules and documented a recovery procedure for support.'
  await page.getByLabel('“Dispatch”, bullet 1').fill(edited)
  await button('Save bullet').click()
  await expect(page.locator('.paper-area')).toContainText('Traced unavailable')
  await page.reload()
  await openAdvancedEditor(page)
  const saved = JSON.parse(await page.getByLabel('Résumé data (JSON)').inputValue())
  expect(saved.projects[0].details).toBe(edited + '\n' + next)
})

test('custom sections survive direct edits, formatting and reload', async ({ page }) => {
  await page.goto('/')
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  await button('Explore sample').click()
  // Typing stays available while Discard saves. Hold that request so a fast
  // Enter reliably exercises the busy composer on both local and CI runs.
  let releaseDiscard!: () => void
  const gate = new Promise<void>((resolve) => {
    releaseDiscard = resolve
  })
  const submissions: string[] = []
  await page.route('**/api/projects/*', async (route) => {
    const request = route.request()
    if (request.method() === 'POST') {
      const { type } = request.postDataJSON()
      if (type === 'reply') await gate
      if (type === 'chat') submissions.push(request.url())
    }
    await route.continue()
  })
  const input = page.getByLabel('Message', { exact: true })
  const message = 'Move experience 3 into a new Board Service section'
  const send = button('Send message')
  try {
    await button('Discard').click()
    await input.fill(message)
    await expect(send).toBeDisabled()
    await input.press('Enter')
    await expect(page.getByRole('status').filter({ hasText: 'Your message is still here' })).toBeVisible()
  } finally {
    releaseDiscard()
  }
  await expect(send).toBeEnabled()
  await expect(input).toHaveValue(message)
  expect(submissions).toHaveLength(0)
  const chat = page.waitForResponse((response) =>
    response.request().method() === 'POST' && response.url() === submissions[0],
  )
  await input.press('Enter')
  const response = await chat
  expect(response.ok()).toBeTruthy()
  await response.finished()
  await expect(page.getByText('Applied', { exact: true })).toBeVisible()
  expect(submissions).toHaveLength(1)
  const saved = await page.request.get(submissions[0])
  expect(saved.ok()).toBeTruthy()
  expect((await saved.json()).resume.titles.custom1).toBe('Board Service')
  // Saving a change and painting its PDF text layer complete independently.
  const pdf = page.locator('.paper-area')
  await expect(pdf).toHaveAttribute('aria-busy', 'false', { timeout: 15000 })
  await expect(pdf).toContainText(/Board Service/i)
  await page.getByTitle('Résumé formatting').click()
  await page.getByLabel('Heading for custom1').fill('Board Leadership')
  await button('Move Board Leadership up').click()
  await button('Save formatting').click()
  await expect(pdf).toContainText(/Board Leadership/i, { timeout: 15000 })
  await page.reload()
  await button('Edit').click()
  await expect(page.getByLabel('Section heading', { exact: true })).toHaveValue('Board Leadership')
  await expect(
    page
      .locator('.fields section')
      .filter({ has: page.getByRole('heading', { name: 'Board Leadership' }) })
      .locator('summary'),
  ).toHaveText('Visual Designer')
})

test('chat builds a project, reviews the answer and remembers a skipped question', async ({ page }) => {
  await page.goto('/')
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  const question = page.getByRole('region', { name: 'Current coaching question' })
  const answer = async (text: string) => {
    await page.getByLabel('Message', { exact: true }).fill(text)
    await page.getByLabel('Message', { exact: true }).press('Enter')
    await button('Save').click()
  }
  await page.getByRole('button', { name: /Start from scratch/ }).click()
  await page.getByLabel('Your name').fill('Taylor Example')
  await page.getByLabel('Target role').fill('Junior developer')
  await button('Start with chat').click()
  await expect(question).toContainText('one project')
  const input = page.getByLabel('Message', { exact: true })
  await input.fill('Use Campus')
  await input.press('Enter')
  await button('Apply change').click()
  await expect(question).toContainText('one project')
  await answer('Bus tracker | Node.js')
  await expect(question).toContainText('Bus tracker')
  await button('Chat tools').click()
  await button('No numbers').click()
  await expect(question).toContainText('problem you helped solve')
  await answer('I added a warning when the bus location was stale')
  await expect(question).toContainText('recruiter')
  await button('Skip').click()
  await expect(question).toContainText('skills')
  await page.reload()
  await expect(question).toContainText('skills')
  await button('Chat tools').click()
  await button('Pause').click()
  await expect(button('Coach me')).toBeVisible()
  await expect(page.locator('canvas').first()).toBeVisible()
})

test('mobile coaching handles uncertainty, a correction and a typed save', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 720 })
  await page.goto('/')
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  const input = page.getByLabel('Message', { exact: true })
  const say = async (text: string) => {
    await input.fill(text)
    await input.press('Enter')
    await expect(page.locator('.byline')).toHaveCount(0)
  }
  const question = page.getByRole('region', { name: 'Current coaching question' })
  await page.getByRole('button', { name: /Start from scratch/ }).click()
  await page.getByLabel('Your name').fill('Taylor Example')
  await page.getByLabel('Target role').fill('Junior developer')
  await button('Start with chat').click()
  await expect(question).toContainText('one project')
  await expect(question.getByRole('button')).toHaveCount(2)
  await expect(button('Check spacing & fit')).toHaveCount(0)
  await button('Chat tools').click()
  await expect(button('Pause')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button('Chat tools')).toBeFocused()
  await say('I’m not sure what to say')
  await expect(page.getByRole('log')).toContainText('campus bus tracker')
  await expect(button('Save')).toHaveCount(0)
  await expect(input).toBeInViewport()
  await expect(button('Skip this question')).toBeInViewport()
  await expect(page.getByText('What’s one project you’d like to show an employer?')).toHaveCount(1)
  await page.screenshot({ path: info.outputPath('coach-phone.png') })
  await say('I built a library app using Java')
  await expect(page.locator('.patch')).toContainText('library app')
  await say('I meant I built a reading list using Python')
  await expect(page.locator('.patch')).toContainText('reading list')
  await expect(page.locator('.patch')).not.toContainText('library app')
  await expect(button('Save')).toBeInViewport()
  await say('Looks good')
  await expect(page.getByRole('log')).toContainText('still a preview')
  await say('Save it')
  await expect(question).toContainText('reading list')
  await page.reload()
  await expect(question).toContainText('reading list')
  await expect(page.locator('aside')).toBeInViewport()
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
  await button('Edit').click()
  await expect(page.locator('.fields section details > summary')).toHaveText(['reading list'])
})

test('editing and formatting use saved text, resync the advanced editor and protect invalid JSON across resize', async ({
  page,
}) => {
  await page.goto('/')
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  await button('Explore sample').click()
  await expect(button('Export')).toHaveAttribute('data-preview', 'proposal')
  await button('Compare').click()
  await expect(page.locator('.patch .old')).toContainText('experience working')
  await expect(page.locator('.patch .old del').filter({ hasText: 'working on' })).toHaveText(
    'working on',
  )
  await expect(page.locator('.patch .rewrite')).not.toContainText('experience working')
  await button('Edit').click()
  await expect(page.getByRole('textbox', { name: 'Summary', exact: true })).toHaveValue(
    /experience working/,
  )
  await openAdvancedEditor(page)
  const source = page.getByLabel('Résumé data (JSON)')
  await expect(source).toHaveValue(/experience working/)
  await button('Résumé formatting').click()
  await page.getByLabel('Paper size').selectOption('Letter')
  await page.keyboard.press('Escape')
  await button('Keep editing').click()
  await expect(page.getByLabel('Paper size')).toHaveValue('Letter')
  await button('Save formatting').click()
  await expect(source).toHaveValue(/"paperSize": "Letter"/)
  await expect(source).toHaveValue(/experience working/)
  await source.fill('{')
  await page.setViewportSize({ width: 375, height: 740 })
  await button('Preview').click()
  await button('Editor').click()
  await expect(source).toHaveValue('{')
  await expect(button('Save changes')).toBeDisabled()
})
test('Sign-in gate protects the editor, opens a verified workspace and clears it on logout', async ({page})=>{
  await page.goto('/#resume/invalid')
  await expect(page.getByText('Welcome to Studio')).toBeVisible()
  await expect(page.getByText('Explore sample')).toHaveCount(0)
  const email='lifecycle@example.org'
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.getByLabel('Email address').fill(email)
  await button('Continue with email').click()
  await expect(page.getByLabel('Sign-in code')).toBeVisible()
  await expect(page.getByRole('button', {name: /Resend in/})).toBeDisabled()
  const code = inbox.get(email)!
  await page.getByLabel('Sign-in code').fill(code === '000000' ? '111111' : '000000')
  await button('Verify and continue').click()
  await expect(page.getByRole('alert')).toContainText('incorrect or expired')
  await page.getByLabel('Sign-in code').fill(code.slice(0,3) + ' ' + code.slice(3))
  await expect(page.getByLabel('Sign-in code')).toHaveValue(code)
  await button('Verify and continue').click()
  await button('Explore sample').click()
  await button('Account').click()
  const downloading=page.waitForEvent('download')
  await button('Download account data').click()
  const data=JSON.parse(await readFile(await (await downloading).path(),'utf8'))
  expect(data.projects).toHaveLength(1)
  const saved=await page.context().cookies()
  await button('Sign out').click()
  await expect(page.getByLabel('Email address')).toBeVisible()
  await page.context().addCookies(saved)
  await page.reload()
  await expect(page.getByLabel('Email address')).toBeVisible()
  await page.setViewportSize({width:375,height:680})
  await page.getByLabel('Email address').fill('mobile@example.org')
  await button('Continue with email').click()
  await expect(page.getByLabel('Sign-in code')).toBeVisible()
  await page.getByLabel('Sign-in code').fill(inbox.get('mobile@example.org')!)
  await button('Verify and continue').click()
  await button('Account').click()
  await button('Delete account').click()
  await page.getByLabel('Type DELETE to confirm').fill('DELETE')
  await button('Permanently delete account').click()
  await expect(page.getByLabel('Email address')).toBeVisible()
})
test('editing and saving still work when browser storage is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Storage blocked', 'SecurityError') },
    })
    Storage.prototype.setItem = () => { throw new DOMException('Storage full', 'QuotaExceededError') }
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore sample' }).click()
  const edit = page.getByRole('tab', { name: 'Edit', exact: true })
  await edit.click()
  const name = page.getByLabel('Name', { exact: true })
  await name.fill('Taylor Example')
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeHidden()
  await page.reload()
  await edit.click()
  await expect(name).toHaveValue('Taylor Example')
})

test('a stale save offers both a local copy and the latest saved version', async ({ page }) => {
  await page.goto('/')
  const button = (name: string) => page.getByRole(name === 'Edit' || name === 'Chat' ? 'tab' : 'button', { name, exact: true })
  await button('Explore sample').click()
  await button('Edit').click()
  const field = page.getByLabel('Name', { exact: true })
  await field.fill('Local draft')
  const session = await (await page.request.get('/api/session')).json()
  const path = '/api/projects/' + session.projects[0].id
  const saved = await (await page.request.get(path)).json()
  expect(
    (
      await page.request.post(path, {
        data: { type: 'save', resume: { ...saved.resume, name: 'Other tab' }, version: saved.version, rowRevision: saved.rowRevision },
      })
    ).ok(),
  ).toBe(true)
  await button('Save changes').click()
  await expect(field).toHaveValue('Local draft')
  const downloading = page.waitForEvent('download')
  await button('Download my edits').click()
  expect(JSON.parse(await readFile(await (await downloading).path(), 'utf8')).name).toBe('Local draft')
  await button('Load latest').click()
  await button('Discard changes').click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await button('Edit').click()
  await expect(field).toHaveValue('Other tab')
})

test('Account connects a sign-in method and shows the server-confirmed result on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 })
  const linked: string[] = []
  await page.route('**/api/session', async route => {
    const response = await route.fetch()
    const session = await response.json()
    await route.fulfill({ response, json: { ...session, providers: ['google', 'github', 'linkedin'], linked } })
  })
  await page.route('**/api/account/link', async route => {
    expect(route.request().postDataJSON()).toEqual({ provider: 'github' })
    linked.push('github')
    await route.fulfill({ json: { url: '/?linked=github' } })
  })
  await page.goto('/')
  await page.getByRole('button', {name:'Account', exact:true}).click()
  const dialog = page.getByRole('dialog', { name: 'Account' })
  await expect(dialog.getByText('Email code')).toBeVisible()
  await expect(dialog.getByRole('button',{name:'Connect Google'})).toBeVisible()
  await expect(dialog.getByText('Connected',{exact:true})).toHaveCount(0)
  await dialog.getByRole('button',{name:'Connect GitHub'}).click()
  await expect(dialog.getByText('Connected',{exact:true})).toHaveCount(1)
  await expect(dialog.getByRole('button',{name:'Connect LinkedIn'})).toBeVisible()
  expect(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth)).toBeTruthy()
  await page.goto('/?link=retry&error=email_does_not_match')
  await expect(dialog.getByRole('alert')).toContainText('same verified email')
  await expect(dialog.getByText('Connected',{exact:true})).toHaveCount(1)
  expect(new URL(page.url()).search).toBe('')
})
