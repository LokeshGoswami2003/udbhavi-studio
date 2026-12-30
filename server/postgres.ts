import { randomUUID } from 'node:crypto'
import type { PoolClient } from 'pg'
import { setTimeout as delay } from 'node:timers/promises'
import { sample, schema, type Project, type ProjectSummary, type Resume } from '../shared/resume.ts'
import { Problem, copyTitle, newProject, nextProject, digest, type ProjectOptions } from './store.ts'
import { database, transaction } from './database.ts'
import type { Attempt } from './modelTurn.ts'

export type Write = {
  token: string
  lease?: string
  turn?: string
  signal?: AbortSignal
  source?: Project
}
const changed = () => new Problem(409, 'This project changed. Reload to see the latest version.')
const missing = () => new Problem(404, 'Project not found.')
const expired = () => new Problem(401, 'Your session expired. Sign in again before continuing.')
const busy = () =>
  new Problem(409, 'Another reply is in progress in this chat. Try again when it finishes.')
const active = `o.status='active'`
// The session ID comes only from Better Auth's verified cookie lookup. Check it
// again under lock before commits, including after a long model call.
const sessionSQL = `SELECT o.id AS owner FROM public.studio_session s
 JOIN public.studio_user u ON u.id=s."userId" AND u."emailVerified"
 JOIN studio.owners o ON o.auth_user_id=u.id
 WHERE s.id=$1 AND s."expiresAt">clock_timestamp() AND ${active}`
const projectsSQL = `SELECT id,title, floor(extract(epoch from updated)*1000)::float8 AS updated,
 (body->>'version')::integer AS version,
 CASE WHEN NOT (body->'resume' ? 'structure') THEN body#>>'{resume,template}' END AS template,
 (body->>'jobCopy')::boolean AS "jobCopy", body#>>'{resume,role}' AS role,
 jsonb_array_length(body->'threads') AS chats,
 (SELECT t->>'id' FROM jsonb_array_elements(body->'threads') t
 WHERE EXISTS(SELECT FROM jsonb_array_elements(t->'messages') m
 WHERE m->'base'=body->'version' AND m ? 'change' AND NOT m ? 'status') LIMIT 1) AS "reviewThread",
 sample::int AS sample FROM studio.projects WHERE owner=$1 ORDER BY updated DESC,id`
const stamp = `floor(extract(epoch from created)*1000)::float8 AS created`
function project(row: { body: Project; revision: number } | undefined) {
  if (!row) throw missing()
  // JSONB object key order differs from the wire schema. Normalize the document on read.
  return { ...row.body, resume: schema.parse(row.body.resume), rowRevision: row.revision }
}
async function scope(c: PoolClient, owner: string) {
  await c.query("SELECT set_config('studio.owner',$1,true)", [owner])
}
async function lock(c: PoolClient, owner: string, token: string) {
  if (!(await c.query(sessionSQL + ' AND o.id=$2 FOR UPDATE OF o,s', [token, owner])).rowCount)
    throw expired()
  await scope(c, owner)
}
async function snapshot(c: PoolClient, p: Project, reason: string) {
  await c.query('INSERT INTO studio.versions(project,version,reason,data) VALUES($1,$2,$3,$4)', [
    p.id,
    p.version,
    reason,
    p.resume,
  ])
}
async function insert(
  c: PoolClient,
  owner: string,
  title: string,
  resume: Resume,
  options: ProjectOptions = {},
) {
  const p = newProject(title, resume, options)
  if (!options.demo) {
    const { rows } = await c.query('SELECT title FROM studio.projects WHERE owner=$1', [owner])
    if (rows.length >= 30)
      throw new Problem(409, 'Résumé limit reached. Remove an old résumé to make room for another.')
    if (options.originalId) p.title = copyTitle(title, new Set(rows.map((r) => r.title.toLowerCase())))
  }
  await c.query('INSERT INTO studio.projects(id,owner,title,body,sample) VALUES($1,$2,$3,$4,$5)', [
    p.id,
    owner,
    p.title,
    p,
    !!options.demo,
  ])
  await snapshot(c, p, options.demo ? 'Sample résumé' : 'Initial draft')
  return { ...p, rowRevision: 1 }
}
async function finishTurn(c: PoolClient, owner: string, id: string, write: Write) {
  if (
    write.turn &&
    !(
      await c.query(
        `UPDATE studio.turns SET state='complete'
 WHERE owner=$1 AND id=$2 AND project=$3 AND lease=$4 AND state='pending' AND expires>clock_timestamp()`,
        [owner, write.turn, id, write.lease],
      )
    ).rowCount
  )
    throw changed()
  write.signal?.throwIfAborted()
}

export function openPostgres(url: string) {
  const pool = database(url)
  const shared = Number(process.env.AI_SHARED_DAILY_CALLS ?? 50)
  if (!Number.isSafeInteger(shared) || shared <= 0) throw new Error('Invalid AI_SHARED_DAILY_CALLS')
  const maximum = Number(process.env.AI_ATTEMPT_MICROS)
  const budget = Number(process.env.AI_DAILY_MICROS)
  const price = process.env.AI_PRICE_REVISION?.trim()
  const aiReady =
    Number.isSafeInteger(maximum) && maximum > 0 && Number.isSafeInteger(budget) && budget > 0 && !!price
  // A sleeping compute or a recycled socket can fail the first read. Never replay writes.
  async function read(sql: string, values: unknown[], owner?: string) {
    const query = () =>
      owner
        ? tx(async (c) => {
            await scope(c, owner)
            return c.query(sql, values)
          })
        : pool.query(sql, values)
    try {
      return await query()
    } catch (error) {
      const code = (error as { code?: string }).code
      if (!code || !['ECONNRESET', 'EPIPE', '08006', '57P01', '57P03'].includes(code)) throw error
      await delay(50 + Math.random() * 150)
      return query()
    }
  }
  const tx = <T>(work: (c: PoolClient) => Promise<T>) => transaction(pool, work)
  async function account(owner: string) {
    const { rows } = await read(
      `SELECT u.name,u.email FROM public.studio_user u JOIN studio.owners o ON u.id=o.auth_user_id WHERE o.id=$1 AND ${active}`,
      [owner],
    )
    return (rows[0] as { name: string; email: string } | undefined) ?? null
  }
  async function get(owner: string, id: string, version?: number) {
    const p = project(
      (
        await read(
          'SELECT body,revision FROM studio.projects WHERE owner=$1 AND id=$2',
          [owner, id],
          owner,
        )
      ).rows[0],
    )
    if (version !== undefined && version !== p.version) throw changed()
    return p
  }
  async function summaries(owner: string): Promise<ProjectSummary[]> {
    const { rows } = await read(projectsSQL, [owner], owner)
    return rows.map(({ jobCopy, ...r }) => (jobCopy ? { ...r, jobCopy: true } : r)) as ProjectSummary[]
  }
  async function* archive(owner: string) {
    // Capture the revision vector once. Each subsequent read must still match.
    const manifest = async () =>
      (await read('SELECT id,revision FROM studio.projects WHERE owner=$1 ORDER BY id', [owner], owner))
        .rows
    const ids = await manifest()
    const usage = (
      await read(
        `SELECT to_char(day,'YYYY-MM-DD') AS day,count FROM studio.usage WHERE owner=$1 ORDER BY day`,
        [owner],
      )
    ).rows
    yield ',"projects":['
    let comma = ''
    for (const { id, revision } of ids) {
      const p = await get(owner, id)
      if (p.rowRevision !== revision) throw changed()
      yield comma + JSON.stringify(p)
      comma = ','
    }
    yield '],"versions":['
    comma = ''
    for (const { id, revision } of ids) {
      let after = 0
      for (;;) {
        const { rows } = await read(
          `SELECT v.project,v.version,v.reason,${stamp},v.data
 FROM studio.versions v JOIN studio.projects p ON p.id=v.project
 WHERE p.owner=$1 AND p.id=$2 AND p.revision=$3 AND v.version>$4 ORDER BY v.version LIMIT 8`,
          [owner, id, revision, after],
          owner,
        )
        for (const row of rows) {
          yield comma + JSON.stringify(row)
          comma = ','
          after = row.version
        }
        if (rows.length < 8) break
      }
    }
    if (JSON.stringify(ids) !== JSON.stringify(await manifest())) throw changed()
    yield '],"usage":' + JSON.stringify(usage) + '}'
  }

  return {
    pool,
    aiReady,
    close: () => pool.end(),
    get,
    account,
    summaries,
    archive,
    async dashboard(owner: string) {
      // One consistent read, no project bodies or transcript text sent across the network.
      const { rows } = await read(
        `SELECT a.name,a.email,
   ARRAY(SELECT DISTINCT "providerId" FROM public.studio_account WHERE "userId"=a.id ORDER BY "providerId") AS linked,
   (SELECT coalesce(jsonb_agg(s ORDER BY s.updated DESC,s.id),'[]'::jsonb) FROM (${projectsSQL}) s) AS projects
   FROM studio.owners o JOIN public.studio_user a ON a.id=o.auth_user_id WHERE o.id=$1 AND ${active}`,
        [owner],
        owner,
      )
      const row = rows[0]
      if (!row) throw expired()
      return {
        linked: row.linked as string[],
        account: { email: row.email as string, name: (row.name || row.email.split('@')[0]) as string },
        projects: (row.projects as ProjectSummary[]).map(({ jobCopy, ...r }) =>
          jobCopy ? { ...r, jobCopy: true } : r,
        ),
      }
    },
    async identify(token: string): Promise<string | undefined> {
      if (!token) return
      return (await read(sessionSQL, [token])).rows[0]?.owner
    },
    async member(token: string) {
      const existing = await this.identify(token)
      if (existing) return existing
      return tx(async (c) => {
        const created = await c.query(
          `INSERT INTO studio.owners(id,auth_user_id)
          SELECT $1,u.id FROM public.studio_session s JOIN public.studio_user u ON u.id=s."userId"
          WHERE s.id=$2 AND s."expiresAt">clock_timestamp() AND u."emailVerified"
          ON CONFLICT(auth_user_id) DO NOTHING RETURNING id`,
          [randomUUID(), token],
        )
        const owner = created.rows[0]?.id ?? (await c.query(sessionSQL, [token])).rows[0]?.owner
        if (!owner) throw expired()
        await lock(c, owner, token)
        if (created.rowCount) await insert(c, owner, 'Product Designer', sample, { demo: true })
        return String(owner)
      })
    },
    async logout(token: string, everywhere = false) {
      await pool.query(
        everywhere
          ? 'DELETE FROM public.studio_session WHERE "userId"=(SELECT "userId" FROM public.studio_session WHERE id=$1)'
          : 'DELETE FROM public.studio_session WHERE id=$1',
        [token],
      )
    },
    async deleteAccount(owner: string, token: string) {
      await tx(async (c) => {
        await lock(c, owner, token)
        await c.query(
          'DELETE FROM public.studio_user WHERE id=(SELECT auth_user_id FROM studio.owners WHERE id=$1)',
          [owner],
        )
      })
    },
    async create(owner: string, title: string, resume: Resume, options: ProjectOptions, write: Write) {
      return tx(async (c) => {
        await lock(c, owner, write.token)
        if (options.originalId) {
          const source = write.source
          if (
            !source ||
            source.id !== options.originalId ||
            !(
              await c.query('SELECT FROM studio.projects WHERE id=$1 AND owner=$2 AND revision=$3', [
                source.id,
                owner,
                source.rowRevision,
              ])
            ).rowCount
          )
            throw changed()
        }
        const p = await insert(c, owner, title, resume, options)
        await finishTurn(c, owner, options.originalId ?? p.id, write)
        return p
      })
    },
    async copiedTurn(owner: string, turn: string) {
      const { rows } = await read(
        'SELECT body,revision FROM studio.projects WHERE owner=$1 AND copy_turn=$2',
        [owner, turn],
        owner,
      )
      return rows.length
        ? (project(rows[0]) as Project & { copyTurn: { id: string; hash: string } })
        : undefined
    },
    async save(owner: string, p: Project, reason: string | undefined, write: Write) {
      const next = nextProject(p, reason)
      const { rowRevision, ...body } = next
      return tx(async (c) => {
        await lock(c, owner, write.token)
        const { rows } = await c.query(
          `UPDATE studio.projects SET title=$1,body=$2,updated=clock_timestamp(),revision=revision+1
 WHERE id=$3 AND owner=$4 AND revision=$5 RETURNING revision`,
          [next.title, body, p.id, owner, rowRevision],
        )
        if (!rows.length) {
          if (
            !(await c.query('SELECT FROM studio.projects WHERE id=$1 AND owner=$2', [p.id, owner]))
              .rowCount
          )
            throw missing()
          throw changed()
        }
        if (reason) await snapshot(c, next, reason)
        await finishTurn(c, owner, p.id, write)
        return { ...next, rowRevision: rows[0].revision as number }
      })
    },
    async remove(owner: string, id: string, token: string, revision?: number) {
      await tx(async (c) => {
        await lock(c, owner, token)
        const { rows } = await c.query('SELECT id,revision FROM studio.projects WHERE owner=$1', [owner])
        const p = rows.find((r) => r.id === id)
        if (!p) throw missing()
        if (p.revision !== revision) throw changed()
        if (rows.length < 2) throw new Problem(409, 'Create another résumé before deleting this one.')
        await c.query('DELETE FROM studio.projects WHERE owner=$1 AND id=$2 AND revision=$3', [
          owner,
          id,
          revision,
        ])
      })
    },
    async history(owner: string, id: string) {
      const { rows } = await read(
        `SELECT version,reason,${stamp} FROM studio.versions JOIN studio.projects ON id=project WHERE owner=$1 AND project=$2 ORDER BY version DESC`,
        [owner, id],
        owner,
      )
      if (!rows.length) throw missing()
      return rows
    },
    async versionData(owner: string, id: string, version: number) {
      const { rows } = await read(
        'SELECT data FROM studio.versions JOIN studio.projects ON id=project WHERE owner=$1 AND project=$2 AND version=$3',
        [owner, id, version],
        owner,
      )
      if (!rows.length) throw new Problem(404, 'Version not found.')
      return rows[0].data
    },
    async claim(owner: string, p: Project, thread: string, turn: string, hash: string, token: string) {
      const lease = randomUUID()
      await tx(async (c) => {
        await lock(c, owner, token)
        if (
          !(
            await c.query('SELECT FROM studio.projects WHERE owner=$1 AND id=$2 AND revision=$3', [
              owner,
              p.id,
              p.rowRevision,
            ])
          ).rowCount
        )
          throw changed()
        const prior = (
          await c.query(
            `SELECT request_hash,project,state,expires>clock_timestamp() AS live FROM studio.turns WHERE owner=$1 AND id=$2`,
            [owner, turn],
          )
        ).rows[0]
        if (prior) {
          if (prior.request_hash !== hash || prior.project !== p.id) throw changed()
          if (prior.state === 'pending' && prior.live) throw busy()
          if (prior.state !== 'interrupted')
            throw new Problem(
              409,
              'This request may already have run. Reload and check the chat before sending a new message.',
            )
        }
        if (
          (
            await c.query(
              `SELECT FROM studio.turns WHERE owner=$1 AND thread=$2 AND state='pending' AND expires>clock_timestamp()`,
              [owner, thread],
            )
          ).rowCount
        )
          throw busy()
        await c.query(
          `INSERT INTO studio.turns(owner,id,request_hash,project,thread,expires,state,lease) VALUES($1,$2,$3,$4,$5,now()+interval '5 minutes','pending',$6)
 ON CONFLICT(owner,id) DO UPDATE SET state='pending',lease=excluded.lease,expires=excluded.expires`,
          [owner, turn, hash, p.id, thread, lease],
        )
      })
      return lease
    },
    // Stop can reach a different instance, even before claim(). Serialize with
    // claim and commit on the owner. A stopped ID cannot be reclaimed by a
    // delayed POST. Ordinary transport interruptions remain retryable.
    async stop(owner: string, project: string, thread: string, turn: string, token: string) {
      return tx(async (c) => {
        await lock(c, owner, token)
        const { rowCount } = await c.query(
          `INSERT INTO studio.turns(owner,id,request_hash,project,thread,expires,state,lease)
 SELECT $1,$2,'stopped',p.id,$4::uuid,now(),'interrupted',$5
 FROM studio.projects p WHERE p.id=$3 AND p.owner=$1
 AND EXISTS (SELECT FROM jsonb_array_elements(p.body->'threads') t WHERE t->>'id'=$4::uuid::text)
 ON CONFLICT(owner,id) DO UPDATE SET state='interrupted',request_hash='stopped'
 WHERE studio.turns.project=excluded.project AND studio.turns.thread=excluded.thread
 AND studio.turns.state<>'complete'`,
          [owner, turn, project, thread, randomUUID()],
        )
        if (!rowCount) throw changed()
      })
    },
    async pending(owner: string, turn: string, lease: string) {
      return !!(
        await read(
          `SELECT FROM studio.turns WHERE owner=$1 AND id=$2 AND lease=$3
         AND state='pending' AND expires>clock_timestamp()`,
          [owner, turn, lease],
        )
      ).rowCount
    },
    async interrupt(owner: string, turn: string, lease: string) {
      await pool.query(
        `UPDATE studio.turns SET state='interrupted' WHERE owner=$1 AND id=$2 AND lease=$3 AND state='pending'`,
        [owner, turn, lease],
      )
    },
    async active(owner: string, thread: string) {
      return !!(
        await read(
          `SELECT FROM studio.turns WHERE owner=$1 AND thread=$2 AND state='pending' AND expires>clock_timestamp()`,
          [owner, thread],
        )
      ).rowCount
    },
    async remember(owner: string, key: string) {
      await pool.query(
        `INSERT INTO studio.openings(owner,digest,expires) VALUES($1,$2,now()+interval '1 day')
 ON CONFLICT(owner,digest) DO UPDATE SET expires=excluded.expires`,
        [owner, key],
      )
    },
    async remembered(owner: string, key: string) {
      return !!(
        await read('SELECT FROM studio.openings WHERE owner=$1 AND digest=$2 AND expires>now()', [
          owner,
          key,
        ])
      ).rowCount
    },
    async hit(bucket: string, limit: number, seconds = 60) {
      const { rows } = await pool.query(
        `INSERT INTO studio.limits(key,hits,expires) VALUES($1,1,now()+$2*interval '1 second')
 ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN studio.limits.expires<=now() THEN 1 ELSE studio.limits.hits+1 END,
 expires=CASE WHEN studio.limits.expires<=now() THEN excluded.expires ELSE studio.limits.expires END RETURNING hits`,
        [digest(bucket), seconds],
      )
      if (rows[0].hits > limit) throw new Problem(429, 'Too many requests. Try again in a minute.')
    },
    async reserve(
      owner: string,
      personal: boolean,
      token: string,
      turn?: string,
      lease?: string,
      attempt?: Attempt,
    ) {
      if (!aiReady)
        throw new Problem(
          503,
          'AI is unavailable right now. You can still edit and download your résumé.',
        )
      const id = randomUUID()
      await tx(async (c) => {
        await lock(c, owner, token)
        if (
          turn &&
          !(
            await c.query(
              `SELECT FROM studio.turns WHERE owner=$1 AND id=$2 AND lease=$3 AND state='pending' AND expires>clock_timestamp() FOR UPDATE`,
              [owner, turn, lease],
            )
          ).rowCount
        )
          throw changed()
        // Never accept the client's clock. A failed personal increment rolls back shared spend too.
        const day = (await c.query("SELECT to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD') AS day"))
          .rows[0].day
        const reset = new Date(Date.parse(day) + 86400000)
        const limit = (prefix: string) =>
          new Problem(
            429,
            prefix + ' Resets ' + reset.toUTCString() + '. You can still edit and download your résumé.',
            reset.getTime(),
          )
        const total = await c.query(
          `INSERT INTO studio.daily_attempts(day,count,reserved_micros)
 SELECT $1,1,$2 WHERE $2::bigint<=$3::bigint
 ON CONFLICT(day) DO UPDATE SET count=studio.daily_attempts.count+1,reserved_micros=studio.daily_attempts.reserved_micros+$2
 WHERE studio.daily_attempts.count<$4 AND studio.daily_attempts.reserved_micros+$2<=$3`,
          [day, maximum, budget, shared],
        )
        if (!total.rowCount) throw limit('Studio’s shared daily AI limit reached.')
        if (
          personal &&
          !(
            await c.query(
              `INSERT INTO studio.usage(owner,day,count) VALUES($1,$2,1)
 ON CONFLICT(owner,day) DO UPDATE SET count=studio.usage.count+1 WHERE studio.usage.count<10`,
              [owner, day],
            )
          ).rowCount
        )
          throw limit('Daily AI limit reached.')
        await c.query(
          'INSERT INTO studio.reservations(id,owner,day,personal,turn_id,reserved_micros,price_revision) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [id, owner, day, personal, turn, maximum, price],
        )
      })
      if (attempt) {
        attempt.record = async (outcome, usage) => {
          await pool.query(
            `UPDATE studio.reservations SET outcome=$3,input_tokens=$4,output_tokens=$5,finished_at=clock_timestamp()
 WHERE id=$1 AND owner=$2 AND outcome IS NULL`,
            [id, owner, outcome, usage?.inputTokens, usage?.outputTokens],
          )
        }
      }
      // Idempotent even after a lost acknowledgement. Never refund a provider attempt.
      return async () => {
        if (personal)
          await pool.query(
            `WITH refund AS (
 UPDATE studio.reservations SET refunded=true WHERE id=$1 AND owner=$2 AND personal AND NOT refunded RETURNING day)
 UPDATE studio.usage SET count=count-1 FROM refund WHERE studio.usage.owner=$2 AND studio.usage.day=refund.day AND count>0`,
            [id, owner],
          )
      }
    },
    async clean() {
      return tx(async (c) =>
        Boolean((await c.query('SELECT studio.sweep() AS acquired')).rows[0].acquired),
      )
    },
  }
}
export type PostgresStore = ReturnType<typeof openPostgres>
