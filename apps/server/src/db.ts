import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Pool } from 'pg'
import { modulesDir } from './modules'

export function openDatabase(schema = 'course') {
  if (!/^(course|test_[a-f0-9]{32})$/.test(schema)) throw new Error('Недопустимая схема')
  const db = new Pool({
    host: '127.0.0.1', port: Number(process.env.MP_DB_PORT ?? 55432),
    database: 'mp_course', user: 'mp_app', password: 'course-local',
    options: '-c search_path=' + schema + ' -c timezone=UTC',
    connectionTimeoutMillis: 5000, max: 5,
  })
  db.on('error', error => console.error('PostgreSQL:', error.message))
  return db
}

function files(dir: string, scope: string) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter(name => name.endsWith('.sql')).sort().map(name => {
    if (!/^\d{3}_[a-z0-9_]+\.sql$/.test(name)) throw new Error('Имя миграции: ' + name)
    const sql = readFileSync(join(dir, name), 'utf8').replace(/\r\n/g, '\n')
    return { id: scope + '/' + name, sql, hash: createHash('sha256').update(sql).digest('hex') }
  })
}

export async function migrate(db: Pool, modules: { id: string }[]) {
  const migrations = [
    ...files(fileURLToPath(new URL('./migrations/', import.meta.url)), 'core'),
    ...modules.flatMap(({ id }) => files(join(modulesDir, id, 'migrations'), 'modules/' + id)),
  ]
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    await client.query("SELECT pg_advisory_xact_lock(hashtext('mp_management'), hashtext(current_setting('search_path')))")
    const { rows: [schema] } = await client.query('SHOW search_path')
    if (schema.search_path === 'course') await client.query('CREATE SCHEMA IF NOT EXISTS course')
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      id text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
    )`)
    const { rows } = await client.query('SELECT id, checksum FROM schema_migrations')
    const applied = new Map(rows.map(row => [row.id, row.checksum]))
    for (const { id, sql, hash } of migrations) {
      if (applied.has(id)) {
        if (applied.get(id) !== hash) throw new Error('Изменена применённая миграция ' + id)
        continue
      }
      await client.query(sql)
      await client.query('INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)', [id, hash])
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally { client.release() }
}
