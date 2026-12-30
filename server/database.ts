import { Pool, type PoolClient } from 'pg'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

export function connection(value: string | undefined, direct = false) {
  const name = direct ? 'DIRECT_DATABASE_URL' : 'DATABASE_URL'
  if (!value || !URL.canParse(value)) throw new Error('Missing or invalid ' + name)
  const url = new URL(value)
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    url.pathname.length < 2
  )
    throw new Error('Invalid ' + name)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (direct && url.hostname.includes('-pooler.'))
    throw new Error('Migrations require a direct connection.')
  if (!direct && url.hostname.endsWith('.neon.tech') && !url.hostname.includes('-pooler.'))
    throw new Error('Use the Neon pooled endpoint for the application.')
  // Do not let URI parameters override host, TLS verification or timeouts.
  if (
    !local &&
    ['disable', 'no-verify', 'allow', 'prefer'].includes(url.searchParams.get('sslmode') ?? '')
  )
    throw new Error('Remote PostgreSQL requires verified TLS.')
  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port || 5432),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    ssl: local ? false : { rejectUnauthorized: true },
    enableChannelBinding: !local,
    // One invocation per Lambda environment. Avoid pinning idle connections
    // across freezes and allow the runtime to finish with an idle pool.
    max: direct || process.env.AWS_LAMBDA_FUNCTION_NAME ? 1 : 3,
    allowExitOnIdle: !!process.env.AWS_LAMBDA_FUNCTION_NAME,
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: 8000,
    maxLifetimeSeconds: 300,
    query_timeout: direct ? 65000 : 12000,
    application_name: direct ? 'studio-migrate' : 'studio',
  }
}
export function database(value: string | undefined, direct = false) {
  const pool = new Pool(connection(value, direct))
  pool.on('error', () => console.error('PostgreSQL idle connection closed'))
  return pool
}

export async function transaction<T>(
  pool: Pool,
  work: (c: PoolClient) => Promise<T>,
  migration = false,
) {
  const c = await pool.connect()
  let broken = false
  try {
    // SET LOCAL is safe with transaction pooling. Never carry request state between clients.
    await c.query(
      `BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='${migration ? '60s' : '8s'}'; SET LOCAL idle_in_transaction_session_timeout='10s'`,
    )
    const result = await work(c)
    await c.query('COMMIT')
    return result
  } catch (e) {
    try {
      await c.query('ROLLBACK')
    } catch {
      broken = true
    }
    throw e
  } finally {
    c.release(broken)
  }
}

const migrations = ['001-studio.sql', '002-isolation.sql', '003-attempts.sql', '004-members.sql']
export async function migrate(value: string | undefined) {
  const pool = database(value, true)
  try {
    const files = await Promise.all(
      migrations.map(async (name) => {
        const sql = (await readFile(new URL(name, import.meta.url), 'utf8')).replaceAll('\r\n', '\n')
        return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') }
      }),
    )
    await transaction(
      pool,
      async (c) => {
        await c.query('SELECT pg_advisory_xact_lock(372091,1)')
        await c.query(
          'CREATE SCHEMA IF NOT EXISTS studio; CREATE TABLE IF NOT EXISTS studio.migrations(name text PRIMARY KEY,checksum text NOT NULL,applied timestamptz NOT NULL DEFAULT now())',
        )
        const { rows } = await c.query('SELECT name,checksum FROM studio.migrations ORDER BY name')
        for (const [i, row] of rows.entries()) {
          if (row.name !== files[i]?.name || row.checksum !== files[i]?.checksum)
            throw new Error('Unexpected migration history')
        }
        for (const file of files.slice(rows.length)) {
          await c.query(file.sql)
          await c.query('INSERT INTO studio.migrations(name,checksum) VALUES($1,$2)', [
            file.name,
            file.checksum,
          ])
        }
      },
      true,
    )
  } finally {
    await pool.end()
  }
}

if (import.meta.main) {
  try {
    await migrate(process.env.DIRECT_DATABASE_URL)
    console.log('Studio schema is current.')
  } catch {
    console.error('Migration failed. Check the direct connection, grants and migration history.')
    process.exitCode = 1
  }
}
