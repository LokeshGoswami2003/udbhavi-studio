import { DatabaseSync } from 'node:sqlite'
import { randomUUID, randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { demoThread, sample, type Project, type Resume, type Reply } from '../shared/resume.ts'

export class Problem extends Error {
  status: number
  resetAt?: number
  constructor(status: number, message: string, resetAt?: number) {
    super(message)
    this.status = status
    this.resetAt = resetAt
  }
}
let hashing = 0
export async function passwordHash(password: string, salt: string) {
  if (hashing >= 2) throw new Problem(503, 'Sign-in is busy. Please try again shortly.')
  hashing++
  try {
    return await new Promise<Buffer>((resolve, reject) =>
      scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 }, (e, key) =>
        e ? reject(e) : resolve(key),
      ),
    )
  } finally {
    hashing--
  }
}
export const digest = (s: string) => createHash('sha256').update(s).digest('hex')
export const lifetime = 7 * 24 * 60 * 60 * 1000

export function openStore(dir: string) {
  const sharedLimit = Number(process.env.AI_SHARED_DAILY_CALLS ?? 50)
  if (!Number.isSafeInteger(sharedLimit) || sharedLimit < 1) throw new Error('AI_SHARED_DAILY_CALLS must be a positive integer.')
  const unlimited = new Set(
    (process.env.AI_UNLIMITED_USER_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean),
  )
  if (dir !== ':memory:') mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(dir === ':memory:' ? dir : join(dir, 'studio.sqlite'))
  db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;')
  db.exec(
    [
      'CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT,email TEXT UNIQUE,salt TEXT,hash BLOB);',
      'CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,owner TEXT REFERENCES users ON DELETE CASCADE,expires INTEGER);',
      'CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,owner TEXT REFERENCES users ON DELETE CASCADE,title TEXT,body TEXT,updated INTEGER);',
      'CREATE TABLE IF NOT EXISTS versions(project TEXT REFERENCES projects ON DELETE CASCADE,version INTEGER,reason TEXT,created INTEGER,data TEXT,PRIMARY KEY(project,version));',
      'CREATE TABLE IF NOT EXISTS usage(owner TEXT REFERENCES users ON DELETE CASCADE,day TEXT,count INTEGER,PRIMARY KEY(owner,day));',
      'CREATE TABLE IF NOT EXISTS daily_attempts(day TEXT PRIMARY KEY,count INTEGER NOT NULL);',
      'INSERT OR IGNORE INTO daily_attempts(day,count) SELECT day,SUM(count) FROM usage GROUP BY day;',
      'CREATE INDEX IF NOT EXISTS session_owner ON sessions(owner);',
      'CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);',
      'CREATE INDEX IF NOT EXISTS usage_day ON usage(day);',
      'CREATE INDEX IF NOT EXISTS by_owner ON projects(owner,updated);',
    ].join('\n'),
  )
  function transaction<T>(fn: () => T) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (e) {
      // SQLite can already have rolled back on an I/O failure.
      if (db.isTransaction) db.exec('ROLLBACK')
      throw e
    }
  }
  let nextSweep = 0
  function clean() {
    const now = Date.now()
    if (now < nextSweep) return
    transaction(() => {
      db.prepare(
        'DELETE FROM sessions WHERE token IN (SELECT token FROM sessions WHERE expires<=? ORDER BY expires LIMIT 500)',
      ).run(now)
      db.exec(
        'DELETE FROM users WHERE id IN (SELECT id FROM users WHERE email IS NULL AND NOT EXISTS(SELECT 1 FROM sessions WHERE owner=users.id) LIMIT 50)',
      )
    })
    nextSweep = now + 60000
  }
  clean()
  const originals = new WeakMap<Project, string>()
  // The caller owns the transaction so the initial sample can be inserted
  // in the same commit as the guest and their session.
  function insertProject(
    owner: string,
    title: string,
    resume: Resume,
    { demo, review, kimiReview, opening, jobDescription, conversation, copyTurn, originalId }: {
      demo?: boolean
      review?: string
      kimiReview?: boolean
      opening?: Reply
      jobDescription?: string
      conversation?: Project['threads'][number]['messages']
      copyTurn?: { id: string; hash: string }
      originalId?: string
    } = {},
  ) {
    const p: Project = {
      id: randomUUID(),
      title,
      resume,
      version: 1,
      ...(jobDescription && originalId && { jobCopy: true }),
      ...(copyTurn && { copyTurn }),
      ...(originalId && { originalId }),
      threads: [
        {
          id: randomUUID(),
          ...(jobDescription && { jobDescription }),
          title: demo
            ? 'Refine summary'
            : opening
              ? 'Build my résumé'
              : review
                ? 'Review draft'
                : 'New chat',
          ...(conversation && { revision: 1 }),
          messages: conversation ?? (demo
            ? demoThread()
            : opening
              ? [{ from: 'studio', ...opening, base: 1 }]
              : review
                ? [{ from: 'studio', text: review, ...(kimiReview && { provider: 'kimi' as const }) }]
                : []),
        },
      ],
    }
    if (Number(db.prepare('SELECT count(*) AS n FROM projects WHERE owner=?').get(owner)?.n) >= 30)
      throw new Problem(409, 'Résumé limit reached. Remove an old résumé to make room for another.')
    if (originalId) {
      const taken = new Set(
        db.prepare('SELECT title FROM projects WHERE owner=?').all(owner)
          .map(row => String(row.title).toLowerCase()),
      )
      const [company, ...role] = title.split(' · ')
      for (let i = 2; taken.has(p.title.toLowerCase()); i++) {
        p.title = [company.slice(0, 65) + ' (' + i + ')', ...role].join(' · ').slice(0, 72)
      }
    }
    const body = JSON.stringify(p)
    db.prepare('INSERT INTO projects VALUES(?,?,?,?,?)').run(p.id, owner, p.title, body, Date.now())
    snapshot(p, demo ? 'Sample résumé' : 'Initial draft')
    originals.set(p, body)
    return p
  }
  function create(...args: Parameters<typeof insertProject>) {
    return transaction(() => insertProject(...args))
  }
  function copiedTurn(owner: string, turn: string) {
    const row = db.prepare("SELECT body FROM projects WHERE owner=? AND json_extract(body,'$.copyTurn.id')=?").get(owner, turn)
    return row && JSON.parse(String(row.body)) as Project & { copyTurn: { id: string; hash: string } }
  }
  function snapshot(p: Project, reason: string) {
    db.prepare('INSERT INTO versions VALUES(?,?,?,?,?)').run(
      p.id,
      p.version,
      reason,
      Date.now(),
      JSON.stringify(p.resume),
    )
  }
  function save(owner: string, p: Project, reason?: string) {
    const original = originals.get(p)
    if (!original) throw new Problem(409, 'Reload your résumé before saving.')
    const next = reason ? structuredClone(p) : p
    if (reason) {
      next.version++
      for (const t of next.threads)
        for (const m of t.messages) if (m.change && !m.status) m.status = 'outdated'
    }
    // Version alone misses concurrent messages, renames and skips.
    const body = JSON.stringify(next)
    transaction(() => {
      const update = db
        .prepare('UPDATE projects SET title=?,body=?,updated=? WHERE owner=? AND id=? AND body=?')
        .run(next.title, body, Date.now(), owner, next.id, original)
      if (!update.changes)
        throw new Problem(409, 'This project changed. Reload to see the latest version.')
      if (reason) snapshot(next, reason)
    })
    originals.set(next, body)
    return next
  }
  const projectById = db.prepare('SELECT body FROM projects WHERE owner=? AND id=?')
  function get(owner: string, id: string, version?: number): Project {
    const row = projectById.get(owner, id)
    if (!row) throw new Problem(404, 'Project not found.')
    const p = JSON.parse(String(row.body)) as Project
    if (version !== undefined && p.version !== version)
      throw new Problem(409, 'This project changed. Reload to see the latest version.')
    originals.set(p, String(row.body))
    return p
  }
  function session(owner: string, previous: string) {
    const token = randomBytes(32).toString('hex')
    db.prepare('DELETE FROM sessions WHERE token=?').run(digest(previous))
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), owner, Date.now() + lifetime)
    return token
  }
  const activeSession = db.prepare('SELECT owner FROM sessions WHERE token=? AND expires>?')
  function identify(token: string) {
    return activeSession.get(digest(token), Date.now())?.owner as string | undefined
  }
  function insertGuest() {
    const id = randomUUID()
    db.prepare('INSERT INTO users(id) VALUES(?)').run(id)
    insertProject(id, 'Product Designer', sample, { demo: true })
    return id
  }
  function startGuestSession(previous: string) {
    return transaction(() => {
      const owner = insertGuest()
      return { owner, token: session(owner, previous) }
    })
  }
  const accountById = db.prepare('SELECT name,email FROM users WHERE id=? AND email IS NOT NULL')
  function account(owner: string) {
    return accountById.get(owner) ?? null
  }
  async function register(owner: string, name: string, email: string, password: string, token: string) {
    const salt = randomBytes(16).toString('hex')
    const hash = await passwordHash(password, salt)
    return transaction(() => {
      if (identify(token) !== owner)
        throw new Problem(409, 'Your session changed. Reload before creating an account.')
      const result = db
        .prepare('UPDATE OR IGNORE users SET name=?,email=?,salt=?,hash=? WHERE id=? AND email IS NULL')
        .run(name, email, salt, hash, owner)
      if (!result.changes) throw new Problem(409, 'Cannot register this account. Try signing in.')
      return session(owner, token)
    })
  }
  async function login(email: string, password: string) {
    const record = db.prepare('SELECT id,salt,hash FROM users WHERE email=?').get(email)
    const hash = await passwordHash(password, String(record?.salt ?? 'unknown'))
    if (!record || !timingSafeEqual(hash, record.hash as Uint8Array))
      throw new Problem(401, 'Incorrect email or password.')
    return String(record.id)
  }
  const demoMessages = JSON.stringify(demoThread())
  const guestProjects = db.prepare(`SELECT id FROM projects WHERE owner=? AND NOT (
    title='Product Designer' AND json_extract(body,'$.version')=1
    AND json_array_length(body,'$.threads')=1
    AND json_extract(body,'$.threads[0].title')='Refine summary'
    AND json_extract(body,'$.threads[0].messages')=?
    AND json_extract(body,'$.threads[0].skipped') IS NULL
    AND EXISTS (SELECT 1 FROM versions WHERE project=projects.id AND version=1 AND reason='Sample résumé')
  )`)
  function guestWork(owner: string) {
    return account(owner) ? [] : guestProjects.all(owner, demoMessages)
  }
  function switchAccount(owner: string, previous: string, destination: string, transfer: boolean) {
    return transaction(() => {
      if (identify(previous) !== owner || account(owner) || !account(destination))
        throw new Problem(409, 'Your session changed. Reload before signing in.')
      const projects = guestWork(owner)
      if (projects.length && !transfer)
        throw new Problem(409, 'Confirm that you want to move your guest projects into this account.')
      const count = Number(
        db.prepare('SELECT count(*) AS n FROM projects WHERE owner=?').get(destination)?.n,
      )
      if (count + projects.length > 30)
        throw new Problem(
          409,
          'These résumés would put your account over the limit. Your guest work is safe. Download a backup or free up space first.',
        )
      for (const project of projects)
        db.prepare('UPDATE projects SET owner=? WHERE owner=? AND id=?').run(
          destination,
          owner,
          project.id,
        )
      return session(destination, previous)
    })
  }
  function reserve(owner: string, personalTurn = true) {
    const day = new Date().toISOString().slice(0, 10)
    transaction(() => {
      const exempt = unlimited.has(owner)
      if (!exempt) {
        const personal = db.prepare('SELECT count FROM usage WHERE day=? AND owner=?').get(day, owner)
        const total = db.prepare('SELECT count FROM daily_attempts WHERE day=?').get(day)
        const shared = Number(total?.count ?? 0)
        if (shared >= sharedLimit || (personalTurn && Number(personal?.count) >= 10)) {
          const reset = new Date(Date.parse(day) + 86400000)
          const label = shared >= sharedLimit ? 'Studio’s shared daily AI limit reached.' : 'Daily AI limit reached.'
          throw new Problem(429, label + ' Resets ' + reset.toUTCString() + '. You can still edit and download your résumé.', reset.getTime())
        }
      }
      // Record even a zero so startup never backfills exempt usage into the shared budget.
      db.prepare(
        'INSERT INTO daily_attempts VALUES(?,?) ON CONFLICT(day) DO UPDATE SET count=count+excluded.count',
      ).run(day, exempt ? 0 : 1)
      if (!exempt) {
        const count = Number(db.prepare('SELECT count FROM daily_attempts WHERE day=?').get(day)?.count)
        if (count === Math.ceil(sharedLimit * 0.8) || count === sharedLimit)
          console.info(JSON.stringify({ event:'shared_ai_usage', day, count, limit: sharedLimit }))
      }
      if (personalTurn) db.prepare(
        'INSERT INTO usage VALUES(?,?,1) ON CONFLICT(owner,day) DO UPDATE SET count=count+1',
      ).run(owner, day)
    })
    let refunded = false
    return () => {
      if (refunded || !personalTurn) return
      refunded = true
      db.prepare('UPDATE usage SET count=count-1 WHERE owner=? AND day=? AND count>0').run(owner, day)
    }
  }
  return {
    db,
    clean,
    guestWork,
    switchAccount,
    create,
    copiedTurn,
    save,
    get,
    session,
    identify,
    guest: () => transaction(insertGuest),
    startGuestSession,
    account,
    login,
    register,
    reserve,
  }
}
