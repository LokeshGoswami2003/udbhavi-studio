import { openPostgres } from './postgres.ts'

export async function cleanup() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for PostgreSQL cleanup.')
  const store = openPostgres(process.env.DATABASE_URL)
  try {
    return await store.clean()
  } finally {
    await store.close()
  }
}
if (import.meta.main) {
  try {
    console.log((await cleanup()) ? 'Expiry batch complete.' : 'Expiry batch already running.')
  } catch {
    console.error('Expiry batch failed.')
    process.exitCode = 1
  }
}
