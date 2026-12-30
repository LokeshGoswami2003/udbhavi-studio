import { randomUUID } from 'node:crypto'
import { database, migrate } from '../server/database.ts'
import { grantAccess } from '../server/grants.ts'

export async function disposable(restricted = false, initialise = true) {
  const value = process.env.TEST_DATABASE_URL
  if (!value) throw new Error('Set TEST_DATABASE_URL to a disposable local PostgreSQL 17 service.')
  const url = new URL(value)
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    throw new Error('Tests require loopback PostgreSQL.')
  const admin = database(value, true)
  const name = 'studio_test_' + randomUUID().replaceAll('-', '')
  const roles: string[] = []
  url.pathname = '/' + name
  async function drop() {
    try {
      await admin.query('DROP DATABASE IF EXISTS ' + name + ' WITH (FORCE)')
      for (const role of roles) await admin.query('DROP ROLE ' + role)
    } finally {
      await admin.end()
    }
  }
  try {
    await admin.query('CREATE DATABASE ' + name)
    if (initialise) await migrate(url.href)
    let previewUrl: string | undefined
    if (restricted) {
      const password = randomUUID()
      await admin.query('CREATE ROLE ' + name + "_api LOGIN PASSWORD '" + password + "'")
      roles.push(name + '_api')
      await admin.query('CREATE ROLE ' + name + '_worker NOLOGIN')
      roles.push(name + '_worker')
      const preview = new URL(url)
      preview.username = name + '_preview'
      preview.password = randomUUID()
      await admin.query('CREATE ROLE ' + preview.username + " LOGIN PASSWORD '" + preview.password + "'")
      roles.push(preview.username)
      await grantAccess(url.href, roles[0], roles[1], roles[2])
      previewUrl = preview.href
      url.username = roles[0]
      url.password = password
    }
    return { url: url.href, previewUrl, drop }
  } catch (e) {
    await drop()
    throw e
  }
}
