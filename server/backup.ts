import { backup, DatabaseSync } from 'node:sqlite'
import { open, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'

// Always create a new private directory. The completion marker is deliberately
// written last so a partial snapshot can never be mistaken for a verified one.
export async function snapshot(source: string, destination: string) {
  const db = new DatabaseSync(join(source, 'studio.sqlite'), { readOnly: true })
  try {
    await mkdir(destination, { mode: 0o700 })
    const output = join(destination, 'studio.sqlite')
    const file = await open(output, 'wx', 0o600)
    await file.close()
    await backup(db, output)
    const verify = new DatabaseSync(output, { readOnly: true })
    try {
      if (
        verify.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
        verify.prepare('PRAGMA foreign_key_check').get()
      )
        throw new Error('Backup failed SQLite checks.')
      const incomplete = verify
        .prepare(
          "SELECT 1 FROM projects p WHERE NOT EXISTS (SELECT 1 FROM versions v WHERE v.project=p.id AND v.version=json_extract(p.body,'$.version')) LIMIT 1",
        )
        .get()
      if (incomplete) throw new Error('Missing current project snapshot.')
    } finally {
      verify.close()
    }
    const marker = await open(join(destination, 'VERIFIED'), 'wx', 0o600)
    await marker.close()
  } finally {
    db.close()
  }
}

if (import.meta.main) {
  if (process.env.DATABASE_URL !== undefined)
    throw new Error('Use a direct PostgreSQL backup for this database.')
  const target = process.argv[2]
  if (!target) throw new Error('Provide a new backup directory on private encrypted storage.')
  await snapshot(resolve(process.env.DATA_DIR || '.data'), resolve(target))
  console.log('Snapshot verified.')
}
