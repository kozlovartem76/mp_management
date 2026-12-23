import { expect, test } from 'vitest'
import { migrate } from './db'
import { loadModules } from './modules'
import { testServer } from './testing'
import { existsSync } from 'node:fs'

test('migrations are repeatable, preserve edits and detect changes to applied SQL', async () => {
  const { db, close } = await testServer()
  try {
    const modules = await loadModules()
    for (const { id } of modules) {
      expect(existsSync(new URL('../../web/src/modules/' + id + '/index.tsx', import.meta.url))).toBe(true)
    }
    await db.query("UPDATE demo_profile SET name = 'Тест'")
    await migrate(db, modules)
    expect((await db.query('SELECT name FROM demo_profile')).rows[0].name).toBe('Тест')
    expect((await db.query('SELECT * FROM daily_metrics')).rowCount).toBe(28)
    await expect(db.query('UPDATE daily_metrics SET stock_units = -1')).rejects.toMatchObject({ code: '23514' })
    await expect(db.query('DELETE FROM stores')).rejects.toMatchObject({ code: '23503' })
    await db.query("UPDATE schema_migrations SET checksum = 'changed' WHERE id = 'core/001_core.sql'")
    await expect(migrate(db, modules)).rejects.toThrow('001_core.sql')
  } finally { await close() }
})
