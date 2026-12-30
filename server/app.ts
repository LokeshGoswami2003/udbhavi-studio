import { readerAssets } from './reader.ts'
import { clarifyDestination, copyPlan, forgetsJob, resetsChat, protectOriginal } from './conversation.ts'
import express, { type Request, type Response, type NextFunction } from 'express'
import { dirname, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { sameContent } from './quality.ts'
import { randomUUID } from 'node:crypto'
import helmet from 'helmet'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import {
  chatFull,
  designRequest,
  maxCoachingNote,
  chatStream,
  editShortcut,
  reviewDecision,
  maxThreads,
  type ChatEvent,
  type ChatStage,
} from '../shared/chat.ts'
import {
  unansweredRequest,
  blank,
  labels,
  schema,
  readField,
  applyChange,
  entryKeys,
  recoveryFields,
  recoverField,
  type Resume,
  type Project,
} from '../shared/resume.ts'
import { activeCoaching, pendingCoachIndex } from '../shared/coaching.ts'
import { startCoaching, continueCoaching } from './coaching.ts'
import { identity, type Delivery } from './auth.ts'
import { Problem, digest } from './store.ts'
import type { PostgresStore, Write } from './postgres.ts'
import type { Generate } from './assistant.ts'
import type { Attempt } from './modelTurn.ts'
import { draftResume, suggest } from './orchestrator.ts'
import { jobTitle } from '../shared/job.ts'
import { compose, recentLayouts } from './renderQueue.ts'
import { trackWork } from './turnMetrics.ts'

const title = z.string().trim().min(1).max(72)
const id = z.uuid()
function eventLine(event: ChatEvent) {
  return JSON.stringify(event) + '\n'
}
const version = z.number().int().positive()
const threadRef = { thread: id, revision: z.int().nonnegative() }
const countEntries = (r: Resume) => entryKeys(r).reduce((n, k) => n + (r[k]?.length ?? 0), 0)
const intent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('rename'), title }),
  z.object({ type: z.literal('thread'), continuation: z.object(threadRef).optional() }),
  z.object({
    type: z.literal('coachingNote'),
    ...threadRef,
    note: z.string().trim().max(maxCoachingNote),
  }),
  z.object({ type: z.literal('renameThread'), ...threadRef, title }),
  z.object({ type: z.literal('deleteThread'), ...threadRef }),
  z.object({
    type: z.literal('target'),
    ...threadRef,
    jobDescription: z.string().trim().max(12000),
    copyTitle: title.optional(),
  }),
  z.object({
    type: z.literal('guide'),
    thread: id,
    revision: threadRef.revision.optional(),
    skipped: z.array(z.string().max(32)).max(60),
  }),
  z.object({ type: z.literal('save'), resume: schema }),
  z.object({ type: z.literal('restore'), target: version, field: z.enum(recoveryFields).optional() }),
  z.object({ type: z.literal('reverseEdit'), ...threadRef, direction: z.enum(['undo', 'redo']) }),
  z.object({
    type: z.literal('reply'),
    thread: id,
    revision: threadRef.revision.optional(),
    index: z.number().int().nonnegative(),
    accept: z.boolean(),
  }),
  z.object({
    type: z.literal('chat'),
    thread: id,
    turnId: id.optional(),
    allowImages: z.boolean().optional(),
    revision: z.int().nonnegative().optional(),
    text: z.string().trim().min(1).max(8000),
    pages: z.number().int().min(1).max(200).optional(),
    ai: z.boolean(),
    tool: z.literal('bullet').optional(),
    direct: z.boolean().optional(),
  }),
])
// Only Vite's content-hashed output is immutable. Revalidate the HTML entry
// point and public files such as template thumbnails on every release.
export function clientFiles() {
  const assets = resolve('dist/assets')
  return express.static('dist', {
    setHeaders(res, path) {
      if (dirname(path) === assets && /-[\w-]{8}\.(?:m?js|css|woff2)$/.test(path))
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    },
  })
}

export function buildApp(
  store: PostgresStore,
  dev = false,
  model?: Generate,
  delivery?: Delivery,
  previewOnly = false,
) {
  const origin = process.env.PUBLIC_ORIGIN
  if (
    origin &&
    (!URL.canParse(origin) || !origin.startsWith('https://') || new URL(origin).origin !== origin)
  )
    throw new Error('PUBLIC_ORIGIN must be a canonical HTTPS origin without a path or trailing slash.')
  const auth = identity(store, origin, delivery, previewOnly)
  const app = express()
  const secure = Boolean(origin)
  const bedrock = !previewOnly && process.env.ENABLE_BEDROCK === 'true' && store.aiReady
  const visualReview = bedrock && process.env.KIMI_VISUAL_REVIEW === 'true'
  const previews = recentLayouts()
  // The review comes back from an editable draft. Only credit Kimi for an
  // opening we actually returned to this owner, without retaining draft text.
  const openingKey = (owner: string, text: string) => digest(JSON.stringify([owner, text.trim()]))
  async function rememberOpening(owner: string, text: string) {
    const key = openingKey(owner, text)
    return store.remember(owner, key)
  }
  const limiter = (limit: number, bucket?: string): express.RequestHandler => {
    // Apply the shared limit on the matched route, including trailing slashes.
    if (bucket) {
      return async (req, _res, next) => {
        await store.hit(bucket + ':' + ipKeyGenerator(req.ip ?? 'unknown'), limit)
        next()
      }
    }
    return rateLimit({
      windowMs: 60000,
      limit,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many requests. Try again in a minute.' },
    })
  }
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
  // Use a dedicated same-origin OCR worker. Only that worker needs WebAssembly.
  for (const [name, asset] of Object.entries(readerAssets)) {
    app.get('/reader/' + name, (_, res) => {
      if (name === 'worker.min.js')
        res.set(
          'Content-Security-Policy',
          "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'",
        )
      const file = dev
        ? resolve(import.meta.dirname, '../node_modules', asset)
        : resolve(import.meta.dirname, '../dist/reader', name)
      res.sendFile(file, { maxAge: '1d' })
    })
  }
  app.get('/health', (_, res) => {
    // Liveness must not wake an idle database.
    res.json({ status: 'ok' })
  })
  const api = express.Router()
  app.use('/api', api)
  // Cheap per-process guard before session lookup, including anonymous page views.
  api.use(limiter(240))
  api.use(async (req, res, next) => {
    res.locals.requestId = randomUUID()
    res.set('X-Request-ID', res.locals.requestId)
    res.set('Cache-Control', 'no-store')
    const expected = origin || 'http://' + req.headers.host
    if (!secure && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? ''))
      throw new Problem(403, 'Invalid host.')
    if (
      req.method !== 'GET' &&
      (!req.is('application/json') || (req.headers.origin && req.headers.origin !== expected))
    )
      throw new Problem(403, 'Invalid request origin or format.')
    const callback =
      req.method === 'GET' && /^\/auth\/callback\/(google|github|linkedin)$/.test(req.path)
    if (req.headers['sec-fetch-site'] === 'cross-site' && !callback)
      throw new Problem(403, 'Cross-site request denied.')
    next()
  })
  if (previewOnly) {
    api.use((req, _res, next) => {
      if (req.method !== 'POST' || req.path !== '/preview') throw new Problem(404, 'Unknown route.')
      next()
    })
  } else api.use('/auth', auth.routes)
  api.use(async (req, res, next) => {
    // Keep signed-out page loads free of database work. Enforce the shared
    // request limit before looking up credentials on any warm worker.
    if (secure && req.headers.cookie)
      await store.hit('session:' + ipKeyGenerator(req.ip ?? 'unknown'), 240)
    const login = await auth.resolve(req.headers.cookie)
    if (!login) {
      if (req.method === 'GET' && req.path === '/session') {
        res.json({
          account: null,
          auth: auth.options,
          projects: [],
          bedrock: false,
          visualReview: false,
        })
        return
      }
      throw new Problem(401, 'Sign in to open Studio.')
    }
    Object.assign(res.locals, login)
    next()
  })
  api.use(express.json({ limit: '384kb' }))
  api.get('/session', async (_, res) => {
    const dashboard = await store.dashboard(res.locals.owner)
    res.json({
      ...dashboard,
      providers: auth.options.providers,
      emailAvailable: auth.emailAvailable(dashboard.account.email),
      bedrock,
      visualReview,
    })
  })
  function requireFresh(res: Response) {
    if (!res.locals.fresh)
      throw new Problem(403, 'For your security, sign out and sign back in before continuing.')
  }
  api.post('/account/link', limiter(6, 'link'), async (req, res) => {
    requireFresh(res)
    await auth.link(req, res)
  })
  api.get('/account/export', limiter(3, 'export'), async (_, res) => {
    const { owner } = res.locals
    requireFresh(res)
    const account = await store.account(owner)
    if (!account) throw new Problem(403, 'Sign in to export account data.')
    async function* archive() {
      yield '{"account":' + JSON.stringify(account)
      yield* store.archive(owner)
    }
    res.attachment('udbhavi-account.json').type('application/json')
    const stream = Readable.from(archive())
    res.on('close', () => stream.destroy())
    stream.on('error', () => {
      console.error(JSON.stringify({ requestId: res.locals.requestId, event: 'export_failed' }))
      res.destroy()
    })
    stream.pipe(res)
  })
  api.delete('/account', limiter(4, 'delete'), async (req, res) => {
    const { owner, token } = res.locals
    requireFresh(res)
    if (req.body?.confirm !== 'DELETE') throw new Problem(400, 'Type DELETE to confirm.')
    await store.deleteAccount(owner, token)
    previews.forget(owner)
    auth.clear(res)
    res.json({ ok: true })
  })
  api.post('/account/logout', async (req, res) => {
    await store.logout(res.locals.token, req.body?.everywhere === true)
    previews.forget(res.locals.owner)
    auth.clear(res)
    res.json({ ok: true })
  })
  api.post('/preview', limiter(90, 'preview'), async (req, res) => {
    const controller = new AbortController()
    res.once('close', () => controller.abort())
    const resume = schema.parse(req.body)
    const { pdf, layout } = await trackWork('preview', controller.signal, () =>
      compose(resume, controller.signal),
    )
    if (!previewOnly) previews.remember(res.locals.owner, resume, layout)
    res.set('X-Studio-Layout', encodeURIComponent(JSON.stringify({ ...layout, pagePlans: undefined })))
    res.type('application/pdf').send(pdf)
  })
  const checkAccess = () => {
    if (!bedrock) throw new Problem(403, 'Kimi is unavailable here. You can still use Edit.')
  }
  // Reserve one personal turn, but charge every call (including invisible
  // repairs and visual reviews) to the shared provider budget.
  const reserve = (res: Response) => {
    const owner = res.locals.owner
    let refund: (() => void | Promise<void>) | undefined
    const failed = () =>
      (res.destroyed && !res.writableFinished) || res.statusCode >= 400 || res.locals.failed
    const refundFailed = async () => {
      if (failed() && refund) await refund()
    }
    res.locals.refundFailed = refundFailed
    res.once('close', () => {
      if (!res.writableFinished)
        void refundFailed().catch(() => console.error('Personal usage refund failed'))
    })
    return async (attempt: Attempt) => {
      checkAccess()
      const release = await store.reserve(
        owner,
        !refund,
        res.locals.token,
        res.locals.turn,
        res.locals.lease,
        attempt,
      )
      if (refund) return
      refund = release
      await refundFailed()
      return async () => {
        await release()
        refund = undefined
      }
    }
  }
  api.post('/design', limiter(6, 'design'), async (req, res) => {
    const { resume } = z.object({ resume: schema }).strict().parse(req.body)
    const controller = new AbortController()
    res.once('close', () => controller.abort())
    checkAccess()
    try {
      const reply = await trackWork('draft', controller.signal, () =>
        suggest(resume, designRequest, [], reserve(res), model, {
          allowImages: false,
          signal: controller.signal,
        }),
      )
      if (!reply.designOnly || !reply.change) throw new Problem(422, reply.text)
      await rememberOpening(res.locals.owner, reply.text)
      res.json({ resume: applyChange(resume, reply.change), text: reply.text })
    } catch (error) {
      if (error instanceof Problem) throw error
      throw new Problem(
        422,
        'I couldn’t fit this layout. Your text is unchanged. Try again or keep this design.',
      )
    }
  })
  api.post('/draft', limiter(6, 'draft'), async (req, res) => {
    const { allowImages, ...input } = z
      .object({
        mode: z.enum(['draft', 'import']),
        composeLayout: z.boolean().optional(),
        allowImages: z.boolean().optional(),
        text: z.string().trim().min(1).max(24000),
        links: z
          .array(z.url({ protocol: /^https?$/ }).max(1200))
          .max(40)
          .optional(),
        resume: schema,
      })
      .strict()
      .parse(req.body)
    const controller = new AbortController()
    res.once('close', () => controller.abort())
    try {
      const draft = await trackWork('draft', controller.signal, () =>
        draftResume(input, reserve(res), model, {
          signal: controller.signal,
          allowImages: visualReview && allowImages !== false,
        }),
      )
      await rememberOpening(res.locals.owner, draft.opening ?? draft.text)
      res.json(draft)
    } catch (error) {
      if (error instanceof Problem) throw error
      throw new Problem(
        422,
        'Kimi could not verify this draft. The original is still available. Try shorter notes or check the fields yourself.',
      )
    }
  })
  api.post('/projects', async (req, res) => {
    const data = z
      .object({
        title,
        resume: schema.optional(),
        review: z.string().trim().max(2500).optional(),
        coach: z.boolean().optional(),
        jobDescription: z.string().trim().min(1).max(12000).optional(),
      })
      .parse(req.body)
    if (data.jobDescription) checkAccess()
    const r = data.resume ?? blank()
    res.json(
      await store.create(
        res.locals.owner,
        data.title,
        r,
        {
          review: data.review,
          jobDescription: data.jobDescription,
          kimiReview:
            !!data.review &&
            (await store.remembered(res.locals.owner, openingKey(res.locals.owner, data.review))),
          opening: data.coach && !bedrock ? startCoaching(r) : undefined,
        },
        { token: res.locals.token },
      ),
    )
  })
  const project = (req: Request, res: Response) => store.get(res.locals.owner, id.parse(req.params.id))
  api.get('/projects/:id', async (req, res) => {
    const original = await project(req, res)
    const turn = req.query.copyTurn
    res.json((turn && (await store.copiedTurn(res.locals.owner, id.parse(turn)))) || original)
  })
  api.get('/projects/:id/history', async (req, res) => {
    res.json(await store.history(res.locals.owner, id.parse(req.params.id)))
  })
  async function savedResume(owner: string, projectId: string, target: number) {
    return schema.parse(await store.versionData(owner, projectId, target))
  }
  api.get('/projects/:id/history/:version', async (req, res) => {
    res.json(
      await savedResume(
        res.locals.owner,
        id.parse(req.params.id),
        version.parse(Number(req.params.version)),
      ),
    )
  })
  api.delete('/projects/:id', async (req, res) => {
    await store.remove(
      res.locals.owner,
      id.parse(req.params.id),
      res.locals.token,
      version.optional().parse(req.body?.rowRevision),
    )
    previews.forget(res.locals.owner)
    res.json({ ok: true })
  })
  api.post('/projects/:id/stop', limiter(30, 'stop'), async (req, res) => {
    const { turnId, thread } = z.object({ turnId: id, thread: id }).parse(req.body)
    await store.stop(res.locals.owner, id.parse(req.params.id), thread, turnId, res.locals.token)
    res.json({ ok: true })
  })
  api.post('/projects/:id', async (req, res) => {
    const { owner } = res.locals
    const action = intent.parse(req.body)
    const streaming = action.type === 'chat' && action.ai && req.get('Accept') === chatStream
    const base = version.parse(req.body.version)
    const p = await store.get(owner, id.parse(req.params.id), action.type === 'chat' ? undefined : base)
    const expected = version.optional().parse(req.body.rowRevision)
    function checkRevision() {
      if (p.rowRevision !== undefined && p.rowRevision !== expected)
        throw new Problem(409, 'This project changed. Reload to see the latest version.')
    }
    if (action.type !== 'chat') checkRevision()
    const write: Write = { token: res.locals.token, source: p }
    let reason: string | undefined
    const thread = (p: Project, key: string) => {
      const t = p.threads.find((t) => t.id === key)
      if (!t) throw new Problem(409, 'The list of chats changed. Load the latest version to continue.')
      return t
    }
    const editableThread = async (ref: { thread: string; revision?: number }) => {
      const t = thread(p, ref.thread)
      if (ref.revision !== undefined && ref.revision !== (t.revision ?? 0))
        throw new Problem(409, 'This conversation changed. Reload before continuing.')
      if (await store.active(owner, t.id))
        throw new Problem(409, 'A reply is in progress in this chat. Try again when it finishes.')
      return t
    }
    const newChat = () => ({ id: randomUUID(), title: 'New chat', messages: [] })
    switch (action.type) {
      case 'rename':
        p.title = action.title
        break
      case 'thread': {
        if (p.threads.length >= maxThreads)
          throw new Problem(409, 'Open All chats and delete an old chat to make room for a new one.')
        const from = action.continuation && (await editableThread(action.continuation))
        if (from?.messages.some((m) => m.change && !m.status && m.base === base))
          throw new Problem(409, 'Apply or discard the pending change before continuing.')
        // A continuation carries explicitly saved context only. Do not copy earlier
        // messages, draft claims, review decisions or turn identifiers.
        p.threads.unshift({
          ...newChat(),
          ...(from?.coachingNote && { coachingNote: from.coachingNote }),
          ...(from?.jobDescription && { jobDescription: from.jobDescription }),
        })
        break
      }
      case 'coachingNote': {
        checkAccess()
        const t = await editableThread(action)
        t.coachingNote = action.note || undefined
        t.revision = action.revision + 1
        break
      }
      case 'renameThread': {
        const t = await editableThread(action)
        t.title = action.title
        t.revision = action.revision + 1
        break
      }
      case 'deleteThread': {
        const t = await editableThread(action)
        p.threads = p.threads.filter((item) => item !== t)
        if (!p.threads.length) p.threads.push(newChat())
        break
      }
      case 'guide': {
        const t = await editableThread(action)
        t.skipped = action.skipped
        t.revision = (t.revision ?? 0) + 1
        break
      }
      case 'target': {
        checkAccess()
        const t = await editableThread(action)
        if (t.messages.some((m) => m.change && !m.status && m.base === base))
          throw new Problem(409, 'Apply or discard the pending change before switching jobs.')
        if (action.copyTitle) {
          if (!action.jobDescription) throw new Problem(400, 'Add a job description to create a copy.')
          // Snapshot the server's version, never the displayed proposal. The posting
          // belongs to the new thread from creation, even if the client disconnects.
          res.json(
            await store.create(
              owner,
              action.copyTitle,
              p.resume,
              { jobDescription: action.jobDescription, originalId: p.id },
              write,
            ),
          )
          return
        }
        if ((t.jobDescription ?? '') === action.jobDescription) {
          res.json(p)
          return
        }
        t.jobDescription = action.jobDescription || undefined
        // Leave the visible transcript intact while excluding the previous job from future prompts.
        t.contextStart = t.messages.length
        t.revision = action.revision + 1
        break
      }
      case 'save':
        reason = 'Manual edit'
        if (p.resume.template !== action.resume.template) reason = action.resume.template + ' template'
        else if (p.resume.compact !== action.resume.compact) reason = 'Adjusted spacing'
        // A purely visual change cannot invalidate an answer in progress.
        if (sameContent(p.resume, action.resume)) {
          for (const t of p.threads)
            if (activeCoaching(t.messages, base)) t.messages.at(-1)!.base = base + 1
        }
        p.resume = action.resume
        break
      case 'reverseEdit': {
        const t = await editableThread(action)
        const message = t.messages.findLast((m) => editShortcut(m, base) === action.direction)
        if (!message || t.messages.some((m) => m.change && !m.status && m.base === base))
          throw new Problem(
            409,
            'This edit is no longer current. Open Past versions to restore an earlier copy.',
          )
        // Both directions restore the preceding snapshot. Each reversal
        // creates another version, so the two exact documents alternate.
        p.resume = await savedResume(owner, p.id, base - 1)
        const redo = action.direction === 'redo'
        message.status = redo ? 'applied' : 'undone'
        if (redo) {
          message.reappliedAt = base + 1
          message.savedTitle = p.title
        }
        t.revision = action.revision + 1
        reason = redo ? 'Redid a chat edit' : 'Undid a chat edit'
        break
      }
      case 'restore': {
        const saved = await savedResume(owner, p.id, action.target)
        if (action.field) {
          const next = schema.safeParse(recoverField(p.resume, saved, action.field))
          if (!next.success)
            throw new Problem(
              422,
              'This section would make the résumé too long. Shorten another section first.',
            )
          if (JSON.stringify(next.data) === JSON.stringify(schema.parse(p.resume)))
            throw new Problem(409, 'This section already matches the selected version.')
          p.resume = next.data
          reason = 'Restored ' + labels[action.field].toLowerCase() + ' from version ' + action.target
          break
        }
        p.resume = saved
        if (action.target === base - 1) {
          for (const thread of p.threads)
            for (const message of thread.messages)
              if (editShortcut(message, base) === 'undo') message.status = 'undone'
        }
        reason = 'Restored version ' + action.target
        break
      }
      case 'reply': {
        const t = await editableThread(action)
        const msg = t.messages[action.index]
        if (!msg?.change || msg.status || msg.base !== base)
          throw new Problem(409, 'Suggestion is no longer current.')
        const previousResume = p.resume
        const priorFocus = activeCoaching(t.messages.slice(0, action.index - 1), base)
        const continueInterview = pendingCoachIndex(t.messages, base) === action.index
        t.revision = (t.revision ?? 0) + 1
        msg.status = action.accept ? 'applied' : 'discarded'
        if (action.accept) {
          p.resume = applyChange(p.resume, msg.change)
          msg.savedTitle = p.title
          reason =
            msg.change.field === 'projectDetails'
              ? 'Revised project'
              : msg.change.field === 'details'
                ? 'Revised experience'
                : 'Updated ' + labels[msg.change.field].toLowerCase()
          if (msg.coach?.step) reason = 'Reviewed ' + msg.coach.step.label
          else if (msg.designOnly) reason = 'Custom layout'
          else if (msg.reviewOnly && msg.change.field === 'document') reason = 'Reviewed edit'
        }
        if (
          !bedrock &&
          priorFocus &&
          !msg.coach &&
          action.index === t.messages.length - 1 &&
          !chatFull(t.messages.length + 1) &&
          (!action.accept || sameContent(previousResume, p.resume))
        ) {
          t.messages.push({
            from: 'studio',
            text: 'Let’s pick up where we left off.',
            coach: { ...priorFocus, followUp: false },
            base: base + Number(action.accept),
          })
        }
        if (!bedrock && msg.coach?.step && continueInterview && !chatFull(t.messages.length + 1)) {
          const next = continueCoaching(
            p.resume,
            msg.coach,
            t.skipped ?? [],
            action.accept ? '' : 'We can leave that out.',
          )
          t.messages.push({ from: 'studio', ...next, base: base + Number(action.accept) })
        }
        break
      }
      case 'chat': {
        const t = thread(p, action.thread)
        if (action.ai) checkAccess()
        // A response can be lost after commit. A replay returns today's project
        // (including any subsequent Undo) without reserving another AI attempt.
        const requestHash = action.turnId && digest(JSON.stringify({ base, action }))
        const copy = action.turnId && (await store.copiedTurn(owner, action.turnId))
        if (copy) {
          if (copy.originalId !== p.id || copy.copyTurn.hash !== requestHash)
            throw new Problem(409, 'This request changed. Reload before continuing.')
          res.json(copy)
          return
        }
        const replay = action.turnId && t.messages.find((m) => m.turnId === action.turnId)
        if (replay) {
          if (replay.requestHash !== requestHash)
            throw new Problem(409, 'This request changed. Reload before continuing.')
          res.json(p)
          return
        }
        checkRevision()
        if (p.version !== base)
          throw new Problem(409, 'This project changed. Reload to see the latest version.')
        if (action.revision !== undefined && action.revision !== (t.revision ?? 0))
          throw new Problem(409, 'This conversation changed. Reload before continuing.')
        const context = t.messages.slice(t.contextStart ?? 0)
        const clarify = action.ai && clarifyDestination(action.text, context)
        const plan = action.ai && !clarify ? copyPlan(action.text, context, t.jobDescription) : undefined
        if (plan && t.messages.some((m) => m.change && !m.status && m.base === base))
          throw new Problem(409, 'Apply or discard the pending change before making a copy.')
        const protect = protectOriginal(action.text)
        const resending = action.ai && action.text === unansweredRequest(context)
        if (!resending && chatFull(t.messages.length))
          throw new Problem(409, 'Start a new chat to continue.')
        if (bedrock && !action.ai)
          throw new Problem(
            409,
            'Chat now uses Kimi. Refresh to continue or use Edit for manual changes.',
          )
        let reply
        let usedModel = false
        const reset = resetsChat(action.text)
        const detach = forgetsJob(action.text)
        if (detach && t.messages.some((m) => m.change && !m.status && m.base === base))
          throw new Problem(409, 'Apply or discard the current suggestion before removing the posting.')
        const controller = new AbortController()
        write.signal = controller.signal
        res.once('close', () => {
          controller.abort()
          if (write.turn && write.lease && !res.writableFinished)
            void store
              .interrupt(owner, write.turn, write.lease)
              .catch(() => console.error('Turn release failed'))
        })
        {
          if (!action.turnId || !requestHash)
            throw new Problem(400, 'Reload Studio before sending a message.')
          const turn = action.turnId
          const lease = await store.claim(owner, p, t.id, turn, requestHash, write.token)
          write.lease = res.locals.lease = lease
          write.turn = res.locals.turn = turn
          if (res.destroyed) {
            await store.interrupt(owner, turn, lease)
            return
          }
        }
        // A gateway disconnect may never close our local HTTP socket. Check
        // only during a live AI turn. The lease check at commit is authoritative.
        const watch = async () => {
          if (controller.signal.aborted) return
          try {
            if (!(await store.pending(owner, write.turn!, write.lease!))) {
              controller.abort()
              return
            }
          } catch {
            controller.abort()
            return
          }
          if (!controller.signal.aborted) timer = setTimeout(watch, 2000).unref()
        }
        let timer = action.ai ? setTimeout(watch, 2000).unref() : undefined
        res.once('close', () => clearTimeout(timer))
        const writeEvent = (event: ChatEvent) => {
          if (!streaming || res.destroyed) return
          if (!res.headersSent) {
            res.set('Content-Type', chatStream + '; charset=utf-8')
            res.set('X-Accel-Buffering', 'no')
          }
          res.write(eventLine(event))
        }
        const progress = (stage: ChatStage) => writeEvent({ stage })
        const onDelta = (delta: string) => writeEvent({ delta })
        const onResetStream = () => writeEvent({ resetStream: true })
        try {
          if (clarify) {
            reply = {
              chooseDestination: true,
              text: 'Which résumé should I work on? Open the intended file in Your résumés, or say “make a new copy” or “edit this one”. Nothing has changed.',
            }
          } else if (action.ai && reviewDecision(action.text) !== undefined) {
            reply = { text: 'There’s no current preview to apply. Which part would you like to change?' }
          } else if (
            plan &&
            !plan.pasted &&
            (!plan.edit ||
              (!plan.job && /\b(?:this|that|the) (?:job|posting|position)\b/i.test(plan.intro)))
          ) {
            reply = {
              text: plan.job
                ? 'Which part of your experience would you like to highlight?'
                : 'What would you like to change in this copy? You can paste a job description here.',
            }
          } else
            reply = await trackWork('chat', controller.signal, () =>
              suggest(
                p.resume,
                plan ? plan.intro || 'How well do I match this job?' : action.text,
                reset || plan ? [] : resending ? context.slice(0, -2) : context,
                action.ai
                  ? (() => {
                      const charge = reserve(res)
                      return (attempt: Attempt) => {
                        usedModel = true
                        return charge(attempt)
                      }
                    })()
                  : undefined,
                model,
                {
                  version: base,
                  skipped: t.skipped,
                  tool: action.tool,
                  reviewFirst: !!plan || protect || action.direct === false,
                  copyScope: plan?.summary ? 'summary' : plan ? 'copy' : undefined,
                  coachingNote: reset ? undefined : t.coachingNote,
                  jobDescription: reset || detach ? undefined : (plan?.job ?? t.jobDescription),
                  allowImages: visualReview && action.allowImages !== false,
                  measuredLayout: (resume) => previews.read(owner, resume),
                  progress,
                  onDelta: plan || protect ? undefined : onDelta,
                  onResetStream,
                  signal: controller.signal,
                },
              ),
            )
        } catch (error) {
          if (error instanceof Problem) throw error
          if (controller.signal.aborted)
            throw new Problem(409, 'This reply was interrupted. Your draft is still available.')
          if (error instanceof z.ZodError) {
            const field = error.issues[0]?.path.at(-1)
            throw new Problem(
              422,
              field === 'link'
                ? 'Use a complete https:// or http:// link.'
                : ['title', 'name', 'dates', 'subtitle', 'role'].includes(String(field))
                  ? 'Use a single line of up to 240 characters for this field.'
                  : 'Check the field length and format. Your draft is unchanged.',
            )
          }
          throw new Problem(
            422,
            'I couldn’t finish that request. Your résumé is unchanged. Please try again.',
          )
        }
        if (res.destroyed) return
        reply.text = reply.text
          .replace(/\*\*([^*\n]+)\*\*/g, '$1')
          .replace(/\b(?:the )?supplied rows\b/gi, 'your résumé')
        if (plan) {
          // One atomic insert after verification. Never save the source, even
          // when the model claims to have applied an edit or refuses to copy.
          const suffix = plan.label || (plan.job ? 'Job' : 'Copy')
          const name = plan.label
            ? jobTitle(plan.label)
            : p.title.slice(0, 69 - suffix.length).trimEnd() + ' · ' + suffix
          const text = reply.change
            ? plan.summary
              ? 'Here’s a new summary to review in your copy.'
              : 'Here’s a change to review in your copy.'
            : /(?:cannot|can’t|can't|unable to).{0,35}copy/i.test(reply.text)
              ? 'What would you like to change in this copy?'
              : reply.text
          const created = await store.create(
            owner,
            name,
            p.resume,
            {
              originalId: p.id,
              jobDescription: plan.job,
              copyTurn:
                action.turnId && requestHash ? { id: action.turnId, hash: requestHash } : undefined,
              conversation: [
                { from: 'you', text: action.text },
                {
                  ...reply,
                  from: 'studio',
                  text: 'Your original is unchanged. ' + text,
                  base: 1,
                  provider: usedModel ? 'kimi' : undefined,
                  turnId: action.turnId,
                  requestHash,
                  reviewOnly: !!reply.change,
                  before: reply.change ? readField(p.resume, reply.change) : undefined,
                },
              ],
            },
            write,
          )
          if (streaming && res.headersSent) res.end(eventLine({ project: created }))
          else res.json(created)
          return
        }
        if (protect && reply.change) {
          reply.reviewOnly = true
          reply.text = 'This is a preview. Your original is unchanged.'
        }
        if (detach) {
          delete t.jobDescription
          t.contextStart = t.messages.length
        }
        if (reset) {
          delete t.jobDescription
          delete t.coachingNote
          delete t.contextStart
          t.skipped = []
          for (const m of t.messages) if (m.change && !m.status) m.status = 'outdated'
        }
        if (!t.messages.length && t.title === 'New chat') t.title = action.text.slice(0, 44)
        if (reply.change) {
          for (const m of t.messages) if (m.change && !m.status) m.status = 'outdated'
          if (countEntries(applyChange(p.resume, reply.change)) < countEntries(p.resume))
            reply.reviewOnly = true
        }
        if (resending) t.messages.pop()
        else t.messages.push({ from: 'you', text: action.text })
        t.revision = (t.revision ?? 0) + 1
        t.messages.push({
          from: 'studio',
          ...reply,
          ...(action.turnId && { turnId: action.turnId, requestHash }),
          provider: usedModel ? 'kimi' : undefined,
          base,
          before: reply.change ? readField(p.resume, reply.change) : undefined,
        })
        if ((action.direct ?? action.ai) && reply.change && !reply.reviewOnly) {
          p.resume = applyChange(p.resume, reply.change)
          t.messages.at(-1)!.status = 'applied'
          t.messages.at(-1)!.savedTitle = p.title
          reason = 'Edited in chat'
        }
        break
      }
    }
    const saved = await store.save(owner, p, reason, write)
    if (streaming && res.headersSent) res.end(eventLine({ project: saved }))
    else res.json(saved)
  })
  api.use(() => {
    throw new Problem(404, 'Unknown route.')
  })
  api.use(async (e: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.destroyed) return
    // Lambda may freeze as soon as the terminal event is sent.
    res.locals.failed = true
    const { owner, turn, lease, refundFailed } = res.locals
    if (turn && lease)
      await store.interrupt(owner, turn, lease).catch(() => console.error('Turn release failed'))
    if (refundFailed) await refundFailed().catch(() => console.error('Personal usage refund failed'))
    if (res.destroyed) return
    const fail = (status: number, error: string, requestId?: string, resetAt?: number) => {
      // Once progress is visible the HTTP status is fixed. Carry the actual
      // failure code in the terminal event, including stale-version conflicts.
      if (status === 429 && !res.headersSent)
        res.set(
          'Retry-After',
          String(resetAt ? Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)) : 60),
        )
      if (res.headersSent) res.end(eventLine({ status, error, resetAt }))
      else res.status(status).json({ error, requestId, resetAt })
    }
    if (e instanceof Problem) fail(e.status, e.message, undefined, e.resetAt)
    else if (e instanceof z.ZodError || e instanceof SyntaxError)
      fail(400, 'Check your input and field lengths.')
    else if ((e as { status?: number }).status === 413) fail(413, 'This résumé exceeds the size limit.')
    else {
      const requestId = res.locals.requestId
      console.error(
        JSON.stringify({
          event: 'request_failed',
          requestId,
          method: _req.method,
          route: _req.route?.path,
          kind: e instanceof Error ? e.name : 'Unknown',
        }),
      )
      fail(
        503,
        _req.method === 'GET'
          ? 'Studio couldn’t load your data. Try again shortly.'
          : 'Studio couldn’t confirm this change. Keep your draft and check the latest version before trying again.',
        requestId,
      )
    }
  })
  return { app, store }
}
