import type { Pool } from 'pg'
import type {
  CashflowReport, CashflowRow, PnlReport, ReportPeriod, ReportRange, ReportRates,
  ReportRow, UnitEconomicsReport, UnitEconomicsRow, UnitEconomicsTotals,
} from '@mp/core'

// pg отдаёт bigint строкой, чтобы не потерять точность. Копейки укладываются
// в безопасное целое JS (9 007 199 254 740 991 коп. — это 90 триллионов рублей),
// поэтому приводим к числу явно и в одном месте.
const kopecks = (value: string | number | null) => Number(value ?? 0)

export type Filter = { from: string; to: string; storeId: number | null }

type ItemRow = { code: string; name: string; group_code: string; kind: 'income' | 'expense' }

async function items(db: Pool) {
  const result = await db.query<ItemRow>(
    'SELECT code, name, group_code, kind FROM finance_reports_items ORDER BY sort')
  return result.rows
}

async function rates(db: Pool): Promise<ReportRates | null> {
  const result = await db.query(`SELECT usn_percent, vat_percent, acquiring_percent, payout_lag_days
    FROM finance_reports_settings WHERE id = 1`)
  const row = result.rows[0]
  if (!row) return null
  return {
    usnPercent: Number(row.usn_percent),
    vatPercent: Number(row.vat_percent),
    acquiringPercent: Number(row.acquiring_percent),
    payoutLagDays: Number(row.payout_lag_days),
  }
}

export async function reportRange(db: Pool): Promise<ReportRange> {
  const result = await db.query(`
    SELECT to_char(min(day), 'YYYY-MM-DD') AS from_day, to_char(max(day), 'YYYY-MM-DD') AS to_day
    FROM (
      SELECT day FROM daily_metrics
      UNION ALL SELECT day FROM finance_reports_accruals
      UNION ALL SELECT day FROM finance_reports_cashflows
    ) AS days`)
  const { from_day: from, to_day: to } = result.rows[0]
  return from && to ? { from, to } : null
}

/** Отчёт о прибылях и убытках. Начисления, а не платежи. */
export async function pnl(db: Pool, filter: Filter, groupBy: ReportPeriod): Promise<PnlReport> {
  const { from, to, storeId } = filter
  // Выручка, реклама и себестоимость считаются из учебных продаж, остальное — из начислений.
  // Так продажи не дублируются в двух местах и отчёты не расходятся между собой.
  const facts = await db.query<{ code: string; period: string; amount: string }>(`
    WITH bounds AS (SELECT $1::date AS from_day, $2::date AS to_day, $3::int AS store_id),
    sales AS (
      SELECT metric.day, metric.product_id, metric.units_sold,
        metric.revenue_kopecks, metric.ad_spend_kopecks
      FROM daily_metrics AS metric
      JOIN products ON products.id = metric.product_id
      CROSS JOIN bounds
      WHERE metric.day BETWEEN bounds.from_day AND bounds.to_day
        AND (bounds.store_id IS NULL OR products.store_id = bounds.store_id)
    ),
    facts AS (
      SELECT 'revenue' AS code, day, sum(revenue_kopecks)::bigint AS amount
        FROM sales GROUP BY day
      UNION ALL
      SELECT 'ads', day, sum(ad_spend_kopecks)::bigint FROM sales GROUP BY day
      UNION ALL
      SELECT 'cogs', sales.day, sum(sales.units_sold * cost.cost_kopecks)::bigint
        FROM sales
        JOIN finance_reports_product_costs AS cost ON cost.product_id = sales.product_id
        GROUP BY sales.day
      UNION ALL
      SELECT accrual.item_code, accrual.day, sum(accrual.amount_kopecks)::bigint
        FROM finance_reports_accruals AS accrual
        CROSS JOIN bounds
        WHERE accrual.day BETWEEN bounds.from_day AND bounds.to_day
          AND (bounds.store_id IS NULL OR accrual.store_id = bounds.store_id)
        GROUP BY accrual.item_code, accrual.day
    )
    SELECT facts.code, to_char(date_trunc($4::text, facts.day)::date, 'YYYY-MM-DD') AS period,
      sum(facts.amount)::bigint AS amount
    FROM facts
    GROUP BY facts.code, 2
    HAVING sum(facts.amount) <> 0
    ORDER BY 2, 1`, [from, to, storeId, groupBy])

  const catalog = await items(db)
  const named = new Map(catalog.map(item => [item.code, item]))
  const periods = [...new Set(facts.rows.map(row => row.period))].sort()
  const amounts = new Map<string, Record<string, number>>()
  for (const row of facts.rows) {
    if (!named.has(row.code)) continue
    const byPeriod = amounts.get(row.code) ?? {}
    byPeriod[row.period] = kopecks(row.amount)
    amounts.set(row.code, byPeriod)
  }

  const rows: ReportRow[] = []
  const zero = () => Object.fromEntries(periods.map(period => [period, 0]))
  const byPeriodOf = (code: string) => amounts.get(code) ?? {}
  const totalOf = (byPeriod: Record<string, number>) =>
    periods.reduce((sum, period) => sum + (byPeriod[period] ?? 0), 0)

  // Накопленный результат, из которого растут промежуточные итоги.
  const running = zero()
  const apply = (code: string, sign: 1 | -1) => {
    const byPeriod = byPeriodOf(code)
    for (const period of periods) running[period] = (running[period] ?? 0) + sign * (byPeriod[period] ?? 0)
  }
  const line = (code: string, level: 0 | 1 = 0) => {
    const item = named.get(code)
    if (!item) return
    const byPeriod = { ...zero(), ...byPeriodOf(code) }
    rows.push({ code, name: item.name, kind: item.kind, level, byPeriod, total: totalOf(byPeriod) })
  }
  const subtotal = (code: string, name: string) => {
    const byPeriod = { ...running }
    rows.push({ code, name, kind: 'subtotal', level: 0, byPeriod, total: totalOf(byPeriod) })
  }
  // Блок с детализацией: строка-заголовок с суммой блока, затем сами статьи.
  const block = (code: string, name: string, group: string) => {
    const codes = catalog.filter(item => item.group_code === group).map(item => item.code)
    const byPeriod = zero()
    for (const child of codes) {
      const amount = byPeriodOf(child)
      for (const period of periods) byPeriod[period] = (byPeriod[period] ?? 0) + (amount[period] ?? 0)
    }
    rows.push({ code, name, kind: 'expense', level: 0, byPeriod, total: totalOf(byPeriod) })
    for (const period of periods) running[period] = (running[period] ?? 0) - (byPeriod[period] ?? 0)
    for (const child of codes) line(child, 1)
  }

  line('revenue')
  apply('revenue', 1)
  line('returns')
  apply('returns', -1)
  subtotal('net_revenue', 'Чистая выручка')
  line('cogs')
  apply('cogs', -1)
  subtotal('gross_profit', 'Валовая прибыль')
  block('group_mp', 'Удержания маркетплейса', 'mp')
  line('acquiring')
  apply('acquiring', -1)
  line('ads')
  apply('ads', -1)
  subtotal('margin_profit', 'Маржинальная прибыль')
  block('group_fixed', 'Постоянные расходы', 'fixed')
  subtotal('operating_profit', 'Операционная прибыль')
  block('group_tax', 'Налоги', 'tax')
  subtotal('net_profit', 'Чистая прибыль')

  const warnings: string[] = []
  const missing = await db.query<{ count: string }>(`
    SELECT count(*)::text AS count FROM products
    WHERE id IN (
      SELECT metric.product_id FROM daily_metrics AS metric
      JOIN products AS sold ON sold.id = metric.product_id
      WHERE metric.day BETWEEN $1::date AND $2::date
        AND ($3::int IS NULL OR sold.store_id = $3)
    ) AND id NOT IN (SELECT product_id FROM finance_reports_product_costs)`,
  [from, to, storeId])
  const without = Number(missing.rows[0]?.count ?? 0)
  if (without > 0) {
    warnings.push(`Себестоимость не заполнена у ${without} товаров — валовая прибыль завышена.`)
  }
  const empty = catalog
    .filter(item => item.group_code !== 'cash' && !amounts.has(item.code))
    .map(item => item.name)
  if (empty.length) warnings.push('Нет данных по статьям: ' + empty.join(', ') + '.')
  if (storeId !== null) {
    warnings.push('Общефирменные расходы (аренда, зарплаты, сервисы) не распределяются по магазинам и в этот отчёт не вошли.')
  }

  return { periods, rows, rates: await rates(db), warnings }
}

/** Отчёт о движении денежных средств. Платежи, а не начисления. */
export async function cashflow(db: Pool, filter: Filter): Promise<CashflowReport> {
  const { from, to, storeId } = filter
  const moves = await db.query<{
    item_code: string; direction: 'in' | 'out'
    activity: 'operating' | 'investing' | 'financing'; amount: string
  }>(`
    SELECT flow.item_code, flow.direction, flow.activity, sum(flow.amount_kopecks)::bigint AS amount
    FROM finance_reports_cashflows AS flow
    WHERE flow.day BETWEEN $1::date AND $2::date
      AND ($3::int IS NULL OR flow.store_id = $3)
    GROUP BY flow.item_code, flow.direction, flow.activity
    ORDER BY flow.item_code`, [from, to, storeId])

  const catalog = await items(db)
  const named = new Map(catalog.map(item => [item.code, item.name]))
  const rows: CashflowRow[] = []
  const activities = [
    ['operating', 'Операционная деятельность'],
    ['investing', 'Инвестиционная деятельность'],
    ['financing', 'Финансовая деятельность'],
  ] as const

  let income = 0
  let outcome = 0
  for (const [activity, title] of activities) {
    const own = moves.rows.filter(row => row.activity === activity)
    if (!own.length) continue
    const net = own.reduce((sum, row) =>
      sum + (row.direction === 'in' ? 1 : -1) * kopecks(row.amount), 0)
    rows.push({ code: 'activity_' + activity, name: title, kind: 'subtotal', activity, level: 0, total: net })
    for (const row of [...own].sort((a, b) => a.direction === b.direction ? 0 : a.direction === 'in' ? -1 : 1)) {
      rows.push({
        code: row.item_code, name: named.get(row.item_code) ?? row.item_code,
        kind: row.direction, activity, level: 1, total: kopecks(row.amount),
      })
      if (row.direction === 'in') income += kopecks(row.amount)
      else outcome += kopecks(row.amount)
    }
  }
  rows.push({ code: 'total_in', name: 'Поступления — всего', kind: 'subtotal', activity: null, level: 0, total: income })
  rows.push({ code: 'total_out', name: 'Списания — всего', kind: 'subtotal', activity: null, level: 0, total: outcome })
  rows.push({ code: 'net_flow', name: 'Чистый денежный поток', kind: 'subtotal', activity: null, level: 0, total: income - outcome })

  const warnings: string[] = []
  // Остаток на счетах принадлежит компании целиком: по магазинам его не делят.
  let openingKopecks: number | null = null
  let closingKopecks: number | null = null
  if (storeId === null) {
    const opening = await db.query<{ amount: string }>(`
      SELECT (
        coalesce((SELECT amount_kopecks FROM finance_reports_opening_balance WHERE id = 1), 0)
        + coalesce((SELECT sum(CASE WHEN direction = 'in' THEN amount_kopecks ELSE -amount_kopecks END)
                    FROM finance_reports_cashflows WHERE day < $1::date), 0)
      )::bigint AS amount`, [from])
    openingKopecks = kopecks(opening.rows[0]?.amount ?? 0)
    closingKopecks = openingKopecks + income - outcome
  } else {
    warnings.push('Выбран один магазин: показан только его денежный оборот. Остаток на счетах и общефирменные платежи по магазинам не распределяются.')
  }
  if (!moves.rows.length) warnings.push('За выбранный период движений денег нет.')

  return { openingKopecks, closingKopecks, rows, warnings }
}

/** Прибыль по артикулам. Налоги и постоянные расходы по товарам не распределяются. */
export async function unitEconomics(db: Pool, filter: Filter): Promise<UnitEconomicsReport> {
  const { from, to, storeId } = filter
  const result = await db.query<Record<string, string | number>>(`
    WITH bounds AS (SELECT $1::date AS from_day, $2::date AS to_day, $3::int AS store_id),
    sales AS (
      SELECT metric.product_id,
        sum(metric.units_sold)::bigint AS units,
        sum(metric.revenue_kopecks)::bigint AS revenue,
        sum(metric.ad_spend_kopecks)::bigint AS ads
      FROM daily_metrics AS metric
      JOIN products ON products.id = metric.product_id
      CROSS JOIN bounds
      WHERE metric.day BETWEEN bounds.from_day AND bounds.to_day
        AND (bounds.store_id IS NULL OR products.store_id = bounds.store_id)
      GROUP BY metric.product_id
    ),
    charges AS (
      SELECT accrual.product_id,
        coalesce(sum(accrual.amount_kopecks) FILTER (WHERE accrual.item_code = 'mp_commission'), 0)::bigint AS commission,
        coalesce(sum(accrual.amount_kopecks) FILTER (WHERE accrual.item_code = 'mp_logistics'), 0)::bigint AS logistics,
        coalesce(sum(accrual.amount_kopecks) FILTER (WHERE accrual.item_code = 'acquiring'), 0)::bigint AS acquiring,
        coalesce(sum(accrual.amount_kopecks) FILTER (WHERE accrual.item_code = 'returns'), 0)::bigint AS returns
      FROM finance_reports_accruals AS accrual
      CROSS JOIN bounds
      WHERE accrual.day BETWEEN bounds.from_day AND bounds.to_day
        AND accrual.product_id IS NOT NULL
      GROUP BY accrual.product_id
    )
    SELECT products.id AS "productId", products.store_id AS "storeId",
      stores.name AS "storeName", products.sku, products.name AS "productName",
      sales.units, sales.revenue, sales.ads,
      coalesce(sales.units * cost.cost_kopecks, 0)::bigint AS cogs,
      coalesce(charges.commission, 0)::bigint AS commission,
      coalesce(charges.logistics, 0)::bigint AS logistics,
      coalesce(charges.acquiring, 0)::bigint AS acquiring,
      coalesce(charges.returns, 0)::bigint AS returns
    FROM sales
    JOIN products ON products.id = sales.product_id
    JOIN stores ON stores.id = products.store_id
    LEFT JOIN finance_reports_product_costs AS cost ON cost.product_id = products.id
    LEFT JOIN charges ON charges.product_id = products.id
    ORDER BY products.store_id, products.sku`, [from, to, storeId])

  const rows: UnitEconomicsRow[] = result.rows.map(row => {
    const revenueKopecks = kopecks(row.revenue as string)
    const returnsKopecks = kopecks(row.returns as string)
    const cogsKopecks = kopecks(row.cogs as string)
    const commissionKopecks = kopecks(row.commission as string)
    const logisticsKopecks = kopecks(row.logistics as string)
    const acquiringKopecks = kopecks(row.acquiring as string)
    const adsKopecks = kopecks(row.ads as string)
    return {
      productId: Number(row.productId), storeId: Number(row.storeId),
      storeName: String(row.storeName), sku: String(row.sku),
      productName: String(row.productName), unitsSold: kopecks(row.units as string),
      revenueKopecks, returnsKopecks, cogsKopecks, commissionKopecks,
      logisticsKopecks, acquiringKopecks, adsKopecks,
      marginKopecks: revenueKopecks - returnsKopecks - cogsKopecks - commissionKopecks
        - logisticsKopecks - acquiringKopecks - adsKopecks,
    }
  })

  const fields: (keyof UnitEconomicsTotals)[] = ['unitsSold', 'revenueKopecks', 'returnsKopecks',
    'cogsKopecks', 'commissionKopecks', 'logisticsKopecks', 'acquiringKopecks', 'adsKopecks', 'marginKopecks']
  const totals = Object.fromEntries(fields.map(field =>
    [field, rows.reduce((sum, row) => sum + row[field], 0)])) as UnitEconomicsTotals

  const warnings: string[] = []
  const withoutCost = rows.filter(row => row.cogsKopecks === 0 && row.unitsSold > 0)
  if (withoutCost.length) {
    warnings.push('Себестоимость не заполнена: ' + withoutCost.map(row => row.sku).join(', ') + '.')
  }
  warnings.push('Хранение, приёмка, штрафы, постоянные расходы и налоги по артикулам не распределяются — смотрите их в ОПиУ.')

  return { rows, totals, warnings }
}
