import { openDatabase, migrate } from './db'
import { loadModules } from './modules'

const db = openDatabase()
try {
  await migrate(db, await loadModules())
  console.log('Миграции применены.')
} finally { await db.end() }
