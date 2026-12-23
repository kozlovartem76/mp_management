import type { IntegrationOptions } from './integrations'
import { randomUUID } from 'node:crypto'
import { openDatabase } from './db'
import { createServer } from './server'

// Each test gets its own search_path. Never reset a student's course schema.
export async function testServer(integrations: IntegrationOptions = {}) {
  const schema = 'test_' + randomUUID().replaceAll('-', '')
  const db = openDatabase(schema)
  await db.query('CREATE SCHEMA ' + schema)
  const api = createServer(db, integrations)
  const close = async () => {
    try { await db.query('DROP SCHEMA ' + schema + ' CASCADE') }
    finally { await api.close() }
  }
  try {
    await api.ready()
    return { api, db, close }
  } catch (error) {
    await close()
    throw error
  }
}
