import { DatabaseSync } from 'node:sqlite'
import { randomUUID, randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { demoThread, sample, type Project, type Resume } from '../shared/resume.ts'

export class Problem extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
export function passwordHash(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 }, (e, key) =>
      e ? reject(e) : resolve(key),
    ),
  )
}
export const digest = (s: string) => createHash('sha256').update(s).digest('hex')
export const lifetime = 7 * 24 * 60 * 60 * 1000

export function openStore(dir: string) {
  if (dir !== ':memory:') mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(dir === ':memory:' ? dir : join(dir, 'studio.sqlite'))
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;')
  db.exec(
    [
      'CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT,email TEXT UNIQUE,salt TEXT,hash BLOB);',
      'CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,owner TEXT REFERENCES users ON DELETE CASCADE,expires INTEGER);',
      'CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,owner TEXT REFERENCES users ON DELETE CASCADE,title TEXT,body TEXT,updated INTEGER);',
      'CREATE TABLE IF NOT EXISTS versions(project TEXT REFERENCES projects ON DELETE CASCADE,version INTEGER,reason TEXT,created INTEGER,data TEXT,PRIMARY KEY(project,version));',
      'CREATE TABLE IF NOT EXISTS usage(owner TEXT REFERENCES users ON DELETE CASCADE,day TEXT,count INTEGER,PRIMARY KEY(owner,day));',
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
      db.exec('ROLLBACK')
      throw e
    }
  }
  function clean() {
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now())
    db.exec(
      'DELETE FROM users WHERE email IS NULL AND NOT EXISTS(SELECT 1 FROM sessions WHERE owner=users.id)',
    )
  }
  clean()
  function create(owner: string, title: string, resume: Resume, demo = false) {
    const p: Project = {
      id: randomUUID(),
      title,
      resume,
      version: 1,
      threads: [
        {
          id: randomUUID(),
          title: demo ? 'Refine summary' : 'New chat',
          messages: demo ? demoThread() : [],
        },
      ],
    }
    if (Number(db.prepare('SELECT count(*) AS n FROM projects WHERE owner=?').get(owner)?.n) >= 30)
      throw new Problem(409, 'Project limit reached. Remove a project first.')
    transaction(() => {
      db.prepare('INSERT INTO projects VALUES(?,?,?,?,?)').run(
        p.id,
        owner,
        title,
        JSON.stringify(p),
        Date.now(),
      )
      snapshot(p, demo ? 'Sample résumé' : 'Initial draft')
    })
    return p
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
    transaction(() => {
      if (reason) {
        p.version++
        for (const t of p.threads)
          for (const m of t.messages) if (m.change && !m.status) m.status = 'outdated'
        snapshot(p, reason)
      }
      const update = db
        .prepare('UPDATE projects SET title=?,body=?,updated=? WHERE owner=? AND id=?')
        .run(p.title, JSON.stringify(p), Date.now(), owner, p.id)
      if (!update.changes) throw new Problem(404, 'Project not found.')
    })
    return p
  }
  function get(owner: string, id: string, version?: number): Project {
    const row = db.prepare('SELECT body FROM projects WHERE owner=? AND id=?').get(owner, id)
    if (!row) throw new Problem(404, 'Project not found.')
    const p = JSON.parse(String(row.body)) as Project
    if (version !== undefined && p.version !== version)
      throw new Problem(409, 'This project changed. Reload to see the latest version.')
    return p
  }
  function session(owner: string, previous: string) {
    const token = randomBytes(32).toString('hex')
    db.prepare('DELETE FROM sessions WHERE token=?').run(digest(previous))
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), owner, Date.now() + lifetime)
    return token
  }
  function identify(token: string) {
    return db
      .prepare('SELECT owner FROM sessions WHERE token=? AND expires>?')
      .get(digest(token), Date.now())?.owner as string | undefined
  }
  function guest() {
    clean()
    const id = randomUUID()
    db.prepare('INSERT INTO users(id) VALUES(?)').run(id)
    create(id, 'Product Designer', sample, true)
    return id
  }
  function account(owner: string) {
    return db.prepare('SELECT name,email FROM users WHERE id=? AND email IS NOT NULL').get(owner) ?? null
  }
  async function register(owner: string, name: string, email: string, password: string) {
    const salt = randomBytes(16).toString('hex')
    const hash = await passwordHash(password, salt)
    const result = db
      .prepare('UPDATE OR IGNORE users SET name=?,email=?,salt=?,hash=? WHERE id=? AND email IS NULL')
      .run(name, email, salt, hash, owner)
    if (!result.changes) throw new Problem(409, 'Cannot register this account. Try signing in.')
  }
  async function login(email: string, password: string) {
    const record = db.prepare('SELECT id,salt,hash FROM users WHERE email=?').get(email)
    const hash = await passwordHash(password, String(record?.salt ?? 'unknown'))
    if (!record || !timingSafeEqual(hash, record.hash as Uint8Array))
      throw new Problem(401, 'Incorrect email or password.')
    return String(record.id)
  }
  function reserve(owner: string) {
    const day = new Date().toISOString().slice(0, 10)
    transaction(() => {
      const totals = db
        .prepare(
          'SELECT SUM(count) AS total,MAX(CASE WHEN owner=? THEN count ELSE 0 END) AS personal FROM usage WHERE day=?',
        )
        .get(owner, day)
      if (Number(totals?.personal) >= 10 || Number(totals?.total) >= 50)
        throw new Problem(429, 'Daily AI limit reached. The local editor is still available.')
      db.prepare(
        'INSERT INTO usage VALUES(?,?,1) ON CONFLICT(owner,day) DO UPDATE SET count=count+1',
      ).run(owner, day)
    })
  }
  return { db, create, save, get, session, identify, guest, account, login, register, reserve }
}
