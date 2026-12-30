// Operator tool. Keep the browser credential outside the repository and
// separate from the probe token used by GitHub Actions.
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { cookieName } from './social.mjs'

const directory = join(homedir(), '.udbhavi-dev')
const file = join(directory, 'staging-browser')
const digest = (value) => createHash('sha256').update(value).digest('hex')

export function browserCookie(stack, token, now = Date.now()) {
  const params = Object.fromEntries(stack.Parameters.map((p) => [p.ParameterKey, p.ParameterValue]))
  const origin = stack.Outputs.find((o) => o.OutputKey === 'Origin')?.OutputValue
  const expires = Math.min(Number(params.BrowserExpires), Number(params.Expires))
  if (
    stack.StackName !== 'udbhavi-staging' ||
    !/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(origin) ||
    !/^[a-f0-9]{64}$/.test(token) ||
    params.BrowserDigest !== digest(token) ||
    params.BrowserDigest === params.GateDigest ||
    !Number.isSafeInteger(expires) ||
    expires <= now
  )
    throw new Error('Staging access is unavailable or expired.')
  return {
    url: origin,
    name: cookieName,
    value: token,
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    expires: Math.floor(Math.min(expires, now + 3600000) / 1000),
  }
}

async function open() {
  const stack = JSON.parse(
    execFileSync(
      'aws',
      [
        'cloudformation',
        'describe-stacks',
        '--stack-name',
        'udbhavi-staging',
        '--region',
        'ap-southeast-1',
        '--query',
        'Stacks[0]',
        '--output',
        'json',
        '--no-cli-pager',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ),
  )
  const cookie = browserCookie(stack, readFileSync(file, 'utf8'))
  const { chromium } = await import('@playwright/test')
  const browser = await chromium.launch({ channel: 'chrome', headless: false })
  try {
    const context = await browser.newContext()
    await context.addCookies([cookie])
    const page = await context.newPage()
    const response = await page.goto(cookie.url)
    if (response?.status() !== 200 || new URL(page.url()).origin !== cookie.url)
      throw new Error('Unexpected staging page.')
    await page.waitForEvent('close', { timeout: 0 })
  } finally {
    await browser.close()
  }
}

if (import.meta.main) {
  if (process.argv[2] === 'prepare') {
    const token = randomBytes(32).toString('hex')
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    writeFileSync(file, token, { mode: 0o600 })
    console.log('BrowserDigest', digest(token))
    console.log('BrowserExpires', Date.now() + 2 * 3600000)
  } else if (process.argv[2] === 'open') {
    try {
      await open()
    } catch {
      console.error('Unable to open private staging. Check AWS access, Chrome and the browser deadline.')
      process.exitCode = 1
    }
  } else throw new Error('Choose prepare or open.')
}
