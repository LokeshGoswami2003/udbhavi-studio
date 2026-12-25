import express, { type Request, type Response, type NextFunction } from 'express'
import { randomUUID } from 'node:crypto'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { blank, labels, schema, readField, applyChange, type Project } from '../shared/resume.ts'
import { Problem, openStore, lifetime, digest } from './store.ts'
import { suggest } from './orchestrator.ts'
import { compose } from './pdf.ts'

const title = z.string().trim().min(1).max(72)
const credentials = z.object({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(12).max(128),
})
const id = z.uuid()
const version = z.number().int().positive()
const intent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('rename'), title }),
  z.object({ type: z.literal('thread') }),
  z.object({ type: z.literal('save'), resume: schema }),
  z.object({ type: z.literal('restore'), target: version }),
  z.object({
    type: z.literal('reply'),
    thread: id,
    index: z.number().int().nonnegative(),
    accept: z.boolean(),
  }),
  z.object({
    type: z.literal('chat'),
    thread: id,
    text: z.string().trim().min(1).max(3500),
    pages: z.number().int().min(1).max(200),
    ai: z.boolean(),
  }),
])
export function buildApp(dir: string, dev = false) {
  const store = openStore(dir)
  const app = express()
  const secure = Boolean(process.env.PUBLIC_ORIGIN)
  const cookie = secure ? '__Host-studio' : 'studio'
  const bedrock = process.env.ENABLE_BEDROCK === 'true'
  const limiter = (limit: number) =>
    rateLimit({
      windowMs: 60000,
      limit,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many requests. Try again in a minute.' },
    })
  if (secure) app.set('trust proxy', 'loopback')
  app.use(
    helmet({
      contentSecurityPolicy: dev
        ? false
        : {
            directives: {
              'font-src': ["'self'", 'data:', 'blob:'],
              'worker-src': ["'self'", 'blob:'],
              'upgrade-insecure-requests': secure ? [] : null,
            },
          },
      strictTransportSecurity: secure ? undefined : false,
    }),
  )
  app.get('/health', (_, res) => {
    store.db.prepare('SELECT 1').get()
    res.json({ status: 'ok' })
  })
  const api = express.Router()
  app.use('/api', api)
  api.use(limiter(240))
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const expected = process.env.PUBLIC_ORIGIN || 'http://' + req.headers.host
    if (!secure && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? ''))
      throw new Problem(403, 'Invalid host.')
    if (
      req.method !== 'GET' &&
      (!req.is('application/json') || (req.headers.origin && req.headers.origin !== expected))
    )
      throw new Problem(403, 'Invalid request origin or format.')
    if (req.headers['sec-fetch-site'] === 'cross-site')
      throw new Problem(403, 'Cross-site request denied.')
    const token =
      req.headers.cookie
        ?.split(';')
        .map((s) => s.trim())
        .find((s) => s.startsWith(cookie + '='))
        ?.slice(cookie.length + 1) || ''
    let owner = store.identify(token)
    res.locals.signIn = (id: string) =>
      res.cookie(cookie, store.session(id, token), {
        httpOnly: true,
        sameSite: 'lax',
        secure,
        path: '/',
        maxAge: lifetime,
      })
    if (!owner && req.path === '/session' && req.method === 'GET') {
      owner = store.guest()
      res.locals.signIn(owner)
    }
    if (!owner) throw new Problem(401, 'Session expired. Reload to sign in.')
    res.locals.owner = owner
    res.locals.token = token
    next()
  })
  api.use(express.json({ limit: '160kb' }))
  api.get('/session', (_, res) => {
    const { owner } = res.locals
    res.json({
      account: store.account(owner),
      bedrock,
      projects: store.db
        .prepare('SELECT id,title FROM projects WHERE owner=? ORDER BY updated DESC')
        .all(owner),
    })
  })
  api.post('/account/:action', limiter(8), async (req, res) => {
    const { owner, token, signIn } = res.locals
    switch (req.params.action) {
      case 'signup': {
        const { name, email, password } = credentials.extend({ name: title }).parse(req.body)
        await store.register(owner, name, email, password)
        signIn(owner)
        break
      }
      case 'login': {
        const { email, password } = credentials.parse(req.body)
        signIn(await store.login(email, password))
        break
      }
      case 'logout':
        store.db.prepare('DELETE FROM sessions WHERE token=?').run(digest(token))
        res.clearCookie(cookie, { path: '/' })
        break
      default:
        throw new Problem(404, 'Unknown action.')
    }
    res.json({ ok: true })
  })
  api.post('/preview', limiter(90), async (req, res) => {
    const { pdf, layout } = await compose(schema.parse(req.body))
    res.set('X-Studio-Layout', encodeURIComponent(JSON.stringify(layout)))
    res.type('application/pdf').send(pdf)
  })
  api.post('/projects', (req, res) => {
    const data = z.object({ title, resume: schema.optional() }).parse(req.body)
    res.json(store.create(res.locals.owner, data.title, data.resume ?? blank()))
  })
  const project = (req: Request, res: Response) => store.get(res.locals.owner, id.parse(req.params.id))
  api.get('/projects/:id', (req, res) => res.json(project(req, res)))
  api.get('/projects/:id/history', (req, res) => {
    const p = project(req, res)
    res.json(
      store.db
        .prepare('SELECT version,reason,created FROM versions WHERE project=? ORDER BY version DESC')
        .all(p.id),
    )
  })
  api.delete('/projects/:id', (req, res) => {
    const p = project(req, res)
    if (
      Number(
        store.db.prepare('SELECT COUNT(*) AS n FROM projects WHERE owner=?').get(res.locals.owner)?.n,
      ) < 2
    )
      throw new Problem(409, 'Create another project before deleting this one.')
    store.db.prepare('DELETE FROM projects WHERE id=? AND owner=?').run(p.id, res.locals.owner)
    res.json({ ok: true })
  })
  api.post('/projects/:id', async (req, res) => {
    const { owner } = res.locals
    const action = intent.parse(req.body)
    const base = version.parse(req.body.version)
    let p = store.get(owner, id.parse(req.params.id), base)
    let reason: string | undefined
    const thread = (p: Project, key: string) => {
      const t = p.threads.find((t) => t.id === key)
      if (!t) throw new Problem(404, 'Chat not found.')
      return t
    }
    switch (action.type) {
      case 'rename':
        p.title = action.title
        break
      case 'thread':
        if (p.threads.length >= 30) throw new Problem(409, 'Chat limit reached. Create another project.')
        p.threads.unshift({ id: randomUUID(), title: 'New chat', messages: [] })
        break
      case 'save':
        reason = 'Manual edit'
        if (p.resume.template !== action.resume.template) reason = action.resume.template + ' template'
        else if (p.resume.compact !== action.resume.compact) reason = 'Adjusted spacing'
        p.resume = action.resume
        break
      case 'restore': {
        const row = store.db
          .prepare('SELECT data FROM versions WHERE project=? AND version=?')
          .get(p.id, action.target)
        if (!row) throw new Problem(404, 'Version not found.')
        p.resume = schema.parse(JSON.parse(String(row.data)))
        reason = 'Restored version ' + action.target
        break
      }
      case 'reply': {
        const msg = thread(p, action.thread).messages[action.index]
        if (!msg?.change || msg.status || msg.base !== base)
          throw new Problem(409, 'Suggestion is no longer current.')
        msg.status = action.accept ? 'applied' : 'discarded'
        if (action.accept) {
          p.resume = applyChange(p.resume, msg.change)
          reason =
            msg.change.field === 'projectDetails'
              ? 'Revised project'
              : msg.change.field === 'details'
                ? 'Revised experience'
                : 'Updated ' + labels[msg.change.field].toLowerCase()
        }
        break
      }
      case 'chat': {
        let t = thread(p, action.thread)
        if (t.messages.length >= 100) throw new Problem(409, 'Start a new chat to continue.')
        let reply
        const previousLength = t.messages.length
        try {
          reply = await suggest(
            p.resume,
            action.text,
            t.messages,
            action.ai
              ? () => {
                  if (!bedrock || !store.account(owner))
                    throw new Problem(403, 'AI requires an account and server configuration.')
                  store.reserve(owner)
                }
              : undefined,
          )
        } catch (error) {
          if (error instanceof Problem) throw error
          throw new Problem(
            422,
            'Unable to produce a valid suggestion. The draft is unchanged. Try a more specific request or use Edit.',
          )
        }
        p = store.get(owner, p.id, base)
        t = thread(p, action.thread)
        if (t.messages.length !== previousLength)
          throw new Problem(409, 'This conversation changed. Reload before continuing.')
        if (!t.messages.length) t.title = action.text.slice(0, 44)
        t.messages.push(
          { from: 'you', text: action.text },
          {
            from: 'studio',
            ...reply,
            base,
            before: reply.change ? readField(p.resume, reply.change) : undefined,
          },
        )
        break
      }
    }
    res.json(store.save(owner, p, reason))
  })
  api.use(() => {
    throw new Problem(404, 'Unknown route.')
  })
  api.use((e: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (e instanceof Problem) res.status(e.status).json({ error: e.message })
    else if (e instanceof z.ZodError || e instanceof SyntaxError)
      res.status(400).json({ error: 'Check your input and field lengths.' })
    else if ((e as { status?: number }).status === 413)
      res.status(413).json({ error: 'This résumé exceeds the size limit.' })
    else res.status(500).json({ error: 'Could not complete this action. Try again.' })
  })
  return { app, store }
}
