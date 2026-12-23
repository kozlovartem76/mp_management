import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import type { DailyMetric, Product, Store } from '@mp/core'

const params = {
  type: 'object', required: ['storeId'],
  properties: { storeId: { type: 'integer', minimum: 1, maximum: 2147483647 } },
}
const date = { type: 'string', format: 'date', pattern: '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' }
type StoreRequest = { Params: { storeId: number } }

export function registerCatalog(api: FastifyInstance, db: Pool) {
  api.get('/stores', async () =>
    (await db.query<Store>('SELECT id, marketplace, name FROM stores ORDER BY id')).rows)

  api.register(async store => {
    store.addHook<StoreRequest>('preHandler', async (request, reply) => {
      const result = await db.query('SELECT 1 FROM stores WHERE id = $1', [request.params.storeId])
      if (!result.rowCount) return reply.code(404).send({ message: 'Магазин не найден' })
    })
    store.get<StoreRequest>('/products', { schema: { params } }, async request => {
      const result = await db.query<Product>(`SELECT id, store_id AS "storeId", sku, name
        FROM products WHERE store_id = $1 ORDER BY id`, [request.params.storeId])
      return result.rows
    })
    store.get<StoreRequest & { Querystring: { from?: string; to?: string } }>('/daily', {
      schema: { params, querystring: { type: 'object', properties: { from: date, to: date } } },
    }, async (request, reply) => {
      const { from, to } = request.query
      if (from && to && from > to) return reply.code(400).send({ message: 'Проверьте период' })
      const result = await db.query<DailyMetric>(`
        SELECT product_id AS "productId", to_char(day, 'YYYY-MM-DD') AS day,
          units_sold AS "unitsSold", revenue_kopecks AS "revenueKopecks",
          ad_spend_kopecks AS "adSpendKopecks", stock_units AS "stockUnits"
        FROM daily_metrics JOIN products ON products.id = product_id
        WHERE store_id = $1 AND ($2::date IS NULL OR day >= $2) AND ($3::date IS NULL OR day <= $3)
        ORDER BY day, product_id`, [request.params.storeId, from, to])
      return result.rows
    })
  }, { prefix: '/stores/:storeId' })
}
