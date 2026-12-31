import { betterAuth } from 'better-auth'
import { emailOTP } from 'better-auth/plugins/email-otp'
import { toNodeHandler } from 'better-auth/node'
import { createHmac } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import express, { type Request, type Response } from 'express'
import { ipKeyGenerator } from 'express-rate-limit'
import { z } from 'zod'
import { lifetime, Problem } from './store.ts'
import type { PostgresStore } from './postgres.ts'

export type Delivery = (email: string, code: string) => Promise<void>
const providers = ['google', 'github', 'linkedin'] as const
function credentials(provider: string) {
  const clientId = process.env[provider.toUpperCase() + '_CLIENT_ID']?.trim()
  const clientSecret = process.env[provider.toUpperCase() + '_CLIENT_SECRET']?.trim()
  if (!clientId && !clientSecret) return undefined
  if (!clientId || !clientSecret) throw new Error('Incomplete ' + provider + ' configuration')
  return { clientId, clientSecret }
}

function mailer(hosted: boolean): Delivery | undefined {
  if (process.env.STUDIO_LOCAL_MAIL === 'true') {
    if (hosted) throw new Error('Local mail is restricted to loopback development.')
    // Outside the checkout and static assets. Never include codes in API responses or logs.
    return async (email, code) => {
      const dir = join(homedir(), '.udbhavi-dev')
      await mkdir(dir, { recursive: true, mode: 0o700 })
      await writeFile(
        join(dir, 'latest-email.txt'),
        [email, code, new Date().toISOString()].join('\n'),
        { mode: 0o600 },
      )
    }
  }
  const from = process.env.SES_FROM
  const region = process.env.SES_REGION
  if (!from && !region) return
  if (!region || !from || !z.email().safeParse(from).success)
    throw new Error('Configure SES_REGION and SES_FROM.')
  const site =
    process.env.PUBLIC_ORIGIN === 'https://stage.udbhavi.in'
      ? 'Udbhavi Studio test site (stage.udbhavi.in)'
      : process.env.PUBLIC_ORIGIN === 'https://udbhavi.in'
        ? 'Udbhavi Studio (udbhavi.in)'
        : 'Udbhavi Studio'
  return async (email, code) => {
    const { SESv2Client, SendEmailCommand } = await import('@aws-sdk/client-sesv2')
    const client = new SESv2Client({ region, maxAttempts: 1 })
    try {
      await client.send(
        new SendEmailCommand({
          FromEmailAddress: from,
          Destination: { ToAddresses: [email] },
          Content: {
            Simple: {
              Subject: { Data: `Your ${site} sign-in code` },
              Body: {
                Text: {
                  Data: `Use ${code} to sign in to ${site}. This code expires in five minutes. Never share it. If you didn't request it, ignore this email.`,
                },
              },
            },
          },
        }),
        { abortSignal: AbortSignal.timeout(10000) },
      )
    } finally {
      client.destroy()
    }
  }
}

export function identity(
  store: PostgresStore,
  origin: string | undefined,
  delivery?: Delivery,
  previewOnly = false,
) {
  const hosted =
    !!origin || !!process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NODE_ENV === 'production'
  if (hosted && !origin) throw new Error('PUBLIC_ORIGIN is required for hosted sign-in.')
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret || secret.length < 32)
    throw new Error('Set a random BETTER_AUTH_SECRET of at least 32 characters.')
  const baseURL = origin || 'http://127.0.0.1:' + (process.env.PORT || 3030)
  const send = previewOnly ? undefined : (delivery ?? mailer(hosted))
  const localMail = !delivery && process.env.STUDIO_LOCAL_MAIL === 'true'
  const recipient = process.env.STUDIO_OTP_RECIPIENT?.trim().toLowerCase()
  if (process.env.STUDIO_OTP_RECIPIENT !== undefined && !z.email().safeParse(recipient).success)
    throw new Error('Configure a valid STUDIO_OTP_RECIPIENT.')
  const socialProviders = previewOnly
    ? {}
    : {
        google: credentials('google'),
        github: credentials('github'),
        linkedin: credentials('linkedin'),
      }
  const enabled = providers.filter((p) => !!socialProviders[p])
  if (!previewOnly && !send && !enabled.length)
    throw new Error('Configure an email sender or a social sign-in provider.')
  const daily = Number(process.env.AUTH_DAILY_EMAILS || 100)
  if (!Number.isSafeInteger(daily) || daily < 1) throw new Error('Invalid AUTH_DAILY_EMAILS')
  const cookieName = (hosted ? '__Host-' : '') + 'studio.session'
  const otpDigest = (otp: string) =>
    createHmac('sha256', secret)
      .update('studio:otp:' + otp)
      .digest('hex')
  async function deliverCode({ email, otp }: { email: string; otp: string }) {
    if (!send || (recipient && email.toLowerCase() !== recipient)) throw new Error('Email unavailable')
    await send(email, otp)
  }
  const auth = betterAuth({
    appName: 'Udbhavi Studio',
    baseURL,
    secret,
    database: store.pool,
    trustedOrigins: [baseURL],
    logger: { disabled: true },
    telemetry: { enabled: false },
    onAPIError: { errorURL: baseURL + '/?signin=retry' },
    emailAndPassword: { enabled: false },
    socialProviders,
    // Supply the __Host- name ourselves. Better Auth would otherwise prepend __Secure- as well.
    advanced: {
      useSecureCookies: false,
      cookies: { session_token: { name: cookieName } },
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/', secure: hosted },
    },
    user: { modelName: 'studio_user' },
    session: {
      modelName: 'studio_session',
      expiresIn: lifetime / 1000,
      disableSessionRefresh: true,
      deferSessionRefresh: previewOnly,
      cookieCache: { enabled: false },
    },
    verification: { modelName: 'studio_verification' },
    account: {
      modelName: 'studio_account',
      storeStateStrategy: 'database',
      updateAccountOnSignIn: false,
      // Require verification on both sides. A trusted provider would bypass that check.
      accountLinking: {
        enabled: true,
        disableImplicitLinking: false,
        requireLocalEmailVerified: true,
        allowDifferentEmails: false,
        trustedProviders: [],
      },
    },
    databaseHooks: {
      user: { create: { before: async (user) => (user.emailVerified ? { data: user } : false) } },
      account: {
        // A repeated link callback can update an existing account.
        update: {
          before: async (a) => ({
            data: { ...a, accessToken: null, refreshToken: null, idToken: null },
          }),
        },
        create: {
          before: async (a) => ({
            data: { ...a, accessToken: null, refreshToken: null, idToken: null },
          }),
        },
      },
    },
    plugins: [
      emailOTP({
        expiresIn: 300,
        allowedAttempts: 3,
        otpLength: 6,
        resendStrategy: 'rotate',
        storeOTP: { hash: async (otp) => otpDigest(otp) },
        sendVerificationOTP: deliverCode,
      }),
    ],
  })
  const routes = express.Router({ caseSensitive: true, strict: true })
  const handler = toNodeHandler(auth)
  // The browser gets only the session cookie. Keep tokens and provider errors out of JSON.
  function cookies(response: globalThis.Response, res: Response) {
    for (const value of response.headers.getSetCookie()) res.append('Set-Cookie', value)
  }
  routes.get('/callback/:provider', async (req, res) => {
    await store.hit('callback:' + ipKeyGenerator(req.ip ?? 'unknown'), 20)
    if (!enabled.some((p) => p === req.params.provider))
      throw new Problem(404, 'Unknown sign-in method.')
    await handler(req, res)
  })
  routes.use(express.json({ limit: '4kb' }))
  routes.use(async (req, _res, next) => {
    await store.hit('auth:' + ipKeyGenerator(req.ip ?? 'unknown'), 12)
    next()
  })
  async function startSocial(req: Request, res: Response, link: boolean) {
    const provider = z.enum(providers).parse(req.body?.provider)
    if (!enabled.includes(provider)) throw new Problem(400, 'This sign-in method is unavailable.')
    if (!hosted && 'http://' + req.headers.host !== baseURL)
      throw new Problem(400, 'Open Studio at ' + baseURL + ' to continue.')
    const body = {
      provider,
      callbackURL: baseURL + (link ? '/?linked=' + provider : '/'),
      errorCallbackURL: baseURL + (link ? '/?link=retry' : '/?signin=retry'),
      disableRedirect: true,
    }
    let result: globalThis.Response
    if (link) {
      const { rows } = await store.pool.query(
        'SELECT a."providerId" FROM public.studio_account a JOIN studio.owners o ON o.auth_user_id=a."userId" WHERE o.id=$1',
        [res.locals.owner],
      )
      if (rows.some((a) => a.providerId === provider))
        throw new Problem(409, 'That sign-in method is already connected.')
      result = await auth.api.linkSocialAccount({
        headers: new Headers({ cookie: req.headers.cookie ?? '' }),
        asResponse: true,
        body,
      })
    } else {
      result = await auth.api.signInSocial({ asResponse: true, body })
    }
    if (!result.ok) throw new Problem(503, 'Could not start sign-in. Please try again.')
    cookies(result, res)
    res.json({ url: (await result.json()).url })
  }
  routes.post('/social', (req, res) => startSocial(req, res, false))
  const address = z
    .email()
    .max(254)
    .toLowerCase()
    .refine((email) => !localMail || email.endsWith('@example.org'))
  function checkRecipient(email: string) {
    if (recipient && email !== recipient)
      throw new Problem(403, 'Use the approved test email for private staging.')
  }
  routes.post('/code', async (req, res) => {
    if (!send) throw new Problem(404, 'Email sign-in is unavailable.')
    const email = address.parse(req.body?.email)
    checkRecipient(email)
    await store.hit('send:' + email, 1)
    const day = new Date().toISOString().slice(0, 10)
    try {
      await store.hit('mail:' + day, daily, 86400)
    } catch (error) {
      if (!(error instanceof Problem) || error.status !== 429) throw error
      throw new Problem(
        429,
        'Daily email limit reached. Try another sign-in method or come back tomorrow.',
        Date.parse(day) + 86400000,
      )
    }
    // Better Auth's send endpoint absorbs delivery failures. Issue the code with
    // its server-only API and wait for the transport before telling the user.
    const otp = await auth.api.createVerificationOTP({ body: { email, type: 'sign-in' } })
    try {
      await deliverCode({ email, otp })
    } catch {
      // Match the failed issuance only, even if a newer code replaced it.
      await store.pool.query(
        "DELETE FROM public.studio_verification WHERE identifier=$1 AND split_part(value, ':', 1)=$2",
        ['sign-in-otp-' + email, otpDigest(otp)],
      )
      throw new Problem(503, 'We couldn’t send the code. Please try again in a minute.')
    }
    res.json({ ok: true })
  })
  routes.post('/verify', async (req, res) => {
    if (!send) throw new Problem(404, 'Email sign-in is unavailable.')
    const { email, otp } = z.object({ email: address, otp: z.string().regex(/^\d{6}$/) }).parse(req.body)
    checkRecipient(email)
    await store.hit('verify:' + email, 5)
    const invalid = () =>
      new Problem(400, 'That code is incorrect or expired. Check it or request a new one.')
    const result = await auth.api.signInEmailOTP({
      asResponse: true,
      body: { email, otp, name: email.split('@')[0] },
    })
    if (!result.ok) throw invalid()
    cookies(result, res)
    res.json({ ok: true })
  })
  routes.use(() => {
    throw new Problem(404, 'Unknown sign-in action.')
  })
  return {
    routes,
    link: (req: Request, res: Response) => startSocial(req, res, true),
    options: {
      providers: enabled,
      email: !!send,
      localMail,
      ...(recipient && { restrictedEmail: true }),
    },
    emailAvailable: (email: string) =>
      !!send && (!recipient || email.toLowerCase() === recipient) && address.safeParse(email).success,
    clear: (res: Response) =>
      res.clearCookie(cookieName, { path: '/', httpOnly: true, secure: hosted, sameSite: 'lax' }),
    async resolve(cookie?: string) {
      if (!cookie) return
      const session = await auth.api.getSession({ headers: new Headers({ cookie }) })
      if (!session?.user.emailVerified) return
      const token = session.session.id
      const owner = previewOnly ? await store.identify(token) : await store.member(token)
      if (!owner) return
      return {
        token,
        owner,
        fresh: Date.now() - session.session.createdAt.getTime() < 300000,
      }
    },
  }
}
