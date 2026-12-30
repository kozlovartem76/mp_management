import { expect, test } from 'vitest'
import { testServer } from '../../testing'

const url = '/api/v1/modules/oked34-director/summary'
const ackUrl = '/api/v1/modules/oked34-director/ack'

type Signal = {
  kind: string
  level: string
  productId: number
  storeId: number
  sku: string
  productName: string
  storeName: string
  text: string
  isNew: boolean
  metric: Record<string, unknown>
}

const ack = { method: 'POST' as const, url: ackUrl,
  headers: { 'content-type': 'application/json' }, payload: '{}' }

test('сводка считает запас в днях по учебной фикстуре', async () => {
  const { api, close } = await testServer()
  try {
    const result = await api.inject(url)
    expect(result.statusCode).toBe(200)
    const body = result.json() as { asOf: string; quiet: boolean; signals: Signal[] }

    expect(body.asOf).toBe('2026-01-07')
    expect(body.quiet).toBe(false)

    const stock = body.signals.filter(signal => signal.kind === 'stock')
    expect(stock.map(signal => [signal.productId, signal.level, signal.metric.daysLeft]))
      .toEqual([[1, 'critical', 0], [3, 'warning', 11.7], [4, 'warning', 13]])

    // Товар 2 отсекается порогом: 41 шт. при темпе 1,29 шт/день — это 31,9 дня.
    expect(stock.some(signal => signal.productId === 2)).toBe(false)

    // Критический сигнал стоит первым, иначе сводку придётся читать целиком.
    expect(body.signals[0]?.productId).toBe(1)
    expect(body.signals[0]?.metric.stockUnits).toBe(0)
    expect(body.signals[0]?.text).toContain('Товар закончился')

    // CUP-01 живёт в двух магазинах, и это два разных сигнала.
    const cups = body.signals.filter(signal => signal.sku === 'CUP-01')
    expect(cups.map(signal => signal.storeName)).toEqual(['Демо · Север', 'Демо · Юг'])
  } finally { await close() }
})

test('сводка ловит рекламу без продаж и молчит о падении там, где его нет', async () => {
  const { api, close } = await testServer()
  try {
    const body = (await api.inject(url)).json() as { signals: Signal[] }

    const idle = body.signals.filter(signal => signal.kind === 'ad-no-sales')
    expect(idle).toHaveLength(1)
    expect(idle[0]?.productId).toBe(2)
    expect(idle[0]?.metric.days).toEqual(['2026-01-02'])
    expect(idle[0]?.metric.kopecks).toBe(12000)
    expect(idle[0]?.text).toBe('Реклама крутилась без продаж: 2 января. Впустую 120 ₽.')

    // На учебных данных продажи растут, поэтому сигнала о падении быть не должно.
    expect(body.signals.filter(signal => signal.kind === 'sales-drop')).toHaveLength(0)
  } finally { await close() }
})

test('падение продаж срабатывает на товаре с убывающим спросом', async () => {
  const { api, db, close } = await testServer()
  try {
    // Те же семь дней, что и у фикстуры: опорная дата сводки не должна сдвинуться.
    const { rows } = await db.query<{ id: number }>(
      `INSERT INTO products (store_id, sku, name)
       VALUES (1, 'DROP-09', 'Спад продаж') RETURNING id`)
    const productId = rows[0]!.id
    await db.query(
      `INSERT INTO daily_metrics
         (product_id, day, units_sold, revenue_kopecks, ad_spend_kopecks, stock_units)
       SELECT $1, DATE '2026-01-01' + i - 1, sold[i], sold[i] * 10000, 0, 500
       FROM (SELECT ARRAY[5,5,5,5,1,1,1] AS sold) AS fixture
       CROSS JOIN generate_series(1, 7) AS days(i)`, [productId])

    const body = (await api.inject(url)).json() as { asOf: string; signals: Signal[] }
    expect(body.asOf).toBe('2026-01-07')

    const mine = body.signals.filter(signal => signal.productId === productId)
    expect(mine).toHaveLength(1)
    expect(mine[0]?.kind).toBe('sales-drop')
    expect(mine[0]?.metric).toMatchObject({ recent: 1, earlier: 5, dropPercent: 80 })
    expect(mine[0]?.text).toContain('Продажи упали на 80%')
  } finally { await close() }
})

test('просмотренные сигналы не повторяются', async () => {
  const { api, close } = await testServer()
  try {
    const before = (await api.inject(url)).json() as { signals: Signal[] }
    expect(before.signals.every(signal => signal.isNew)).toBe(true)

    const saved = await api.inject(ack)
    expect(saved.statusCode).toBe(200)
    expect(saved.json()).toEqual({ acknowledged: before.signals.length })

    const after = (await api.inject(url)).json() as { quiet: boolean; signals: Signal[] }
    expect(after.quiet).toBe(true)
    expect(after.signals.every(signal => !signal.isNew)).toBe(true)
    // Сигналы остаются на экране — скрывается только пометка «новое».
    expect(after.signals).toHaveLength(before.signals.length)
  } finally { await close() }
})

test('изменившийся сигнал снова считается новым', async () => {
  const { api, db, close } = await testServer()
  try {
    await api.inject(ack)
    expect((await api.inject(url)).json().quiet).toBe(true)

    // Остаток термокружки вырос: отпечаток другой, значит сигнал снова новый.
    await db.query(
      'UPDATE daily_metrics SET stock_units = 12 WHERE product_id = 1 AND day = DATE \'2026-01-07\'')

    const body = (await api.inject(url)).json() as { quiet: boolean; signals: Signal[] }
    expect(body.quiet).toBe(false)
    const stock = body.signals.find(signal => signal.productId === 1 && signal.kind === 'stock')
    expect(stock?.isNew).toBe(true)
    expect(stock?.metric.stockUnits).toBe(12)
  } finally { await close() }
})

test('выход из демо закрывает сводку', async () => {
  const { api, close } = await testServer()
  try {
    expect((await api.inject({ url, cookies: { demo: 'out' } })).statusCode).toBe(401)
    expect((await api.inject({ ...ack, cookies: { demo: 'out' } })).statusCode).toBe(401)
  } finally { await close() }
})
