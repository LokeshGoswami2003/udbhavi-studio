import { escapeIdentifier } from 'pg'
import { database, transaction } from './database.ts'

// Provision login roles and passwords separately. This job only grants the
// privileges needed on a dedicated Studio database, never creates identities.
export async function grantAccess(
  url: string | undefined,
  runtime: string,
  cleanup: string,
  preview?: string,
) {
  if (!runtime || !cleanup || runtime === cleanup) throw new Error('Supply two distinct roles.')
  const roles = preview ? [runtime, cleanup, preview] : [runtime, cleanup]
  if (new Set(roles).size !== roles.length) throw new Error('Supply distinct roles.')
  const pool = database(url, true)
  try {
    await transaction(pool, async (c) => {
      const { rows } = await c.query(
        `SELECT rolname FROM pg_roles WHERE rolname=ANY($1::text[])
 AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb
 AND NOT pg_has_role(rolname, current_user,'MEMBER')`,
        [roles],
      )
      if (rows.length !== roles.length) throw new Error('Check role separation.')
      if (preview) {
        const render = escapeIdentifier(preview)
        await c.query(`
 GRANT USAGE ON SCHEMA studio, public TO ${render};
 GRANT SELECT ON public.studio_user, public.studio_session TO ${render};
 GRANT SELECT(id,auth_user_id,status) ON studio.owners TO ${render};
 GRANT SELECT,INSERT,UPDATE ON studio.limits TO ${render};`)
      }
      const api = escapeIdentifier(runtime),
        worker = escapeIdentifier(cleanup)
      await c.query(`
 REVOKE USAGE ON SCHEMA studio_identity FROM ${api};
 GRANT USAGE ON SCHEMA studio,public TO ${api};
 GRANT SELECT,INSERT,UPDATE,DELETE ON studio.projects,studio.owners,public.studio_user,public.studio_session,public.studio_account,public.studio_verification TO ${api};
 GRANT SELECT,INSERT ON studio.versions TO ${api};
 GRANT SELECT,INSERT,UPDATE ON studio.limits,studio.usage,studio.daily_attempts,studio.reservations,studio.turns,studio.openings TO ${api};
 GRANT USAGE ON SCHEMA studio TO ${worker};
 GRANT EXECUTE ON FUNCTION studio.sweep() TO ${worker};
 `)
    })
  } finally {
    await pool.end()
  }
}
if (import.meta.main) {
  try {
    await grantAccess(process.env.DIRECT_DATABASE_URL, process.argv[2], process.argv[3], process.argv[4])
    console.log('Studio grants applied.')
  } catch {
    console.error('Check the direct connection, migrated schema and restricted roles.')
    process.exitCode = 1
  }
}
