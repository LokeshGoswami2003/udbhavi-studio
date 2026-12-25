import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { buildApp } from '../server/app.ts'
import { once } from 'node:events'
import express from 'express'
import { zipSync, strToU8 } from 'fflate'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'

let url: string
let server: Server
let close: () => void
test.beforeAll(async () => {
  process.env.ENABLE_BEDROCK = 'false'
  delete process.env.PUBLIC_ORIGIN
  const { app, store } = buildApp(':memory:')
  app.use(express.static('dist'))
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  close = () => store.db.close()
})
test.afterAll(() => {
  server.close()
  close()
})
test('review, PDF export, restore, new chat and project import', async ({ page }, info) => {
  page.on('pageerror', (e) => console.log('Page error', e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(msg.text())
  })
  await page.goto(url)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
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
  await button('Export PDF').click()
  const download = await wait
  const data = await readFile(await download.path())
  expect(data.subarray(0, 5).toString()).toBe('%PDF-')
  await page.getByTitle('Version history').click()
  await button('Restore').click()
  await button('Edit').click()
  await expect(page.getByRole('textbox', { name: 'Summary', exact: true })).toHaveValue(
    /experience working/,
  )
  await button('Cancel').click()
  await page.getByTitle('New chat').click()
  await button('Check layout').click()
  await expect(page.getByText(/fits on one A4 page/)).toBeVisible()
  await page.getByLabel('Message', { exact: true }).fill('Set title to Lead Designer')
  await page.getByTitle('Send message').click()
  await button('Apply change').click()
  await expect(page.getByText('Applied', { exact: true })).toBeVisible()
  await button('Edit').click()
  await expect(page.getByLabel('Professional title')).toHaveValue('Lead Designer')
  await button('Cancel').click()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'Application.pdf', mimeType: 'application/pdf', buffer: data })
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog').getByLabel('Name', { exact: true })).toHaveValue('Maya Chen')
  await expect(page.getByRole('dialog').locator('summary').first()).toHaveText('Senior Product Designer')
  await page.getByRole('dialog').locator('summary').first().click()
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Dates' })).toHaveValue(
    '2022 – Present',
  )
  await expect(page.getByRole('dialog').getByRole('textbox', { name: /Details · one/ })).toHaveValue(
    /project creation by 28%\./,
  )
  await expect(page.getByRole('dialog').getByRole('textbox', { name: /Contact details/ })).toHaveValue(
    /maya\.example\.com/,
  )
  await button('Create project').click()
  await expect(button('Application')).toBeVisible()
})
test('phone preview, template switch, manual save and reload', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(button('Apply change')).toBeVisible()
  await page.screenshot({ path: info.outputPath('phone.png') })
  await button('Preview').click()
  await expect(page.locator('canvas').first()).toBeVisible()
  await page.screenshot({ path: info.outputPath('phone-preview.png') })
  await button('Editorial').click()
  await page.getByRole('button', { name: /Modern/ }).click()
  await expect(button('Modern')).toBeVisible()
  await button('Editor').click()
  await button('Edit').click()
  await page.getByLabel('Name', { exact: true }).fill('New Name')
  await button('Save changes').click()
  await expect(button('Save changes')).toBeDisabled()
  await page.reload()
  await button('Edit').click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('New Name')
})

test('signup keeps the guest project and DOCX can be reviewed before saving', async ({ page }) => {
  await page.goto(url)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Account').click()
  await button('Create account').click()
  await page.getByLabel('Display name').fill('Example')
  await page.getByLabel('Email').fill('new-user@example.com')
  await page.getByLabel(/Password/).fill('fictional example password')
  await button('Create an account').click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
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
  await page
    .locator('input[type=file]')
    .setInputFiles({
      name: 'Master.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: file,
    })
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('textbox', { name: 'Skills' })).toHaveValue('Node, SQL')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await expect(button('Master')).toBeVisible()
  await button('Edit').click()
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Aria Example')
})
