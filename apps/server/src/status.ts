import { openDatabase } from './db'

const db = openDatabase()
try {
  const result = await db.query(`SELECT current_setting('server_version') AS postgres,
    current_database() AS database, current_schema() AS schema,
    (SELECT count(*) FROM schema_migrations) AS migrations,
    (SELECT count(*) FROM stores) AS stores, (SELECT count(*) FROM products) AS products,
    (SELECT count(*) FROM daily_metrics) AS metrics`)
  console.table(result.rows)
} finally { await db.end() }
