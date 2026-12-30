import type { Pool } from 'pg'
import type { CourseModule } from '../../modules'

// Пороги запаса в днях. Ниже CRITICAL_DAYS — красный сигнал, ниже WARNING_DAYS — жёлтый.
const CRITICAL_DAYS = 7
const WARNING_DAYS = 14
// Падение считаем значимым, если среднее за последние 3 дня упало на треть и глубже.
const DROP_RATIO = 0.7

export type SignalKind = 'stock' | 'sales-drop' | 'ad-no-sales'

export type SignalRow = {
  kind: SignalKind
  level: 'critical' | 'warning'
  productId: number
  storeId: number
  sku: string
  productName: string
  storeName: string
  asOf: string
  metric: {
    daysLeft?: number | null
    stockUnits?: number
    rate?: number
    recent?: number
    earlier?: number
    dropPercent?: number
    days?: string[]
    kopecks?: number
  }
}

// Опорная дата — последний день в данных, а не сегодняшняя.
// Учебная фикстура заканчивается 2026-01-07, от now() сводка была бы пустой.
const SIGNALS_SQL = `
WITH bounds AS (SELECT max(day) AS as_of FROM daily_metrics),
win AS (
  SELECT m.product_id, m.day, m.units_sold, m.ad_spend_kopecks, m.stock_units
  FROM daily_metrics m, bounds b
  WHERE m.day > b.as_of - 7 AND m.day <= b.as_of
),
agg AS (
  -- Делим на число наблюдавшихся дней: пропущенный день не то же самое, что ноль продаж.
  SELECT product_id, sum(units_sold)::int AS units, count(*)::int AS observed
  FROM win GROUP BY product_id
),
latest AS (
  SELECT DISTINCT ON (product_id) product_id, stock_units
  FROM win ORDER BY product_id, day DESC
),
stock AS (
  SELECT a.product_id, l.stock_units, a.units,
         CASE WHEN a.units > 0 THEN a.units::numeric / a.observed END AS rate
  FROM agg a JOIN latest l USING (product_id)
),
stock_signal AS (
  SELECT product_id,
         CASE WHEN rate IS NULL THEN 'warning'
              WHEN stock_units / rate <= $1 THEN 'critical'
              ELSE 'warning' END AS level,
         jsonb_build_object(
           'daysLeft', CASE WHEN rate IS NOT NULL THEN round(stock_units / rate, 1)::float8 END,
           'stockUnits', stock_units,
           'rate', round(coalesce(rate, 0), 2)::float8
         ) AS metric
  FROM stock
  WHERE rate IS NULL OR stock_units / rate <= $2
),
ranked AS (
  SELECT product_id, units_sold,
         row_number() OVER (PARTITION BY product_id ORDER BY day DESC) AS rn
  FROM win
),
trend AS (
  SELECT product_id,
         avg(units_sold) FILTER (WHERE rn <= 3) AS recent,
         avg(units_sold) FILTER (WHERE rn BETWEEN 4 AND 7) AS earlier
  FROM ranked GROUP BY product_id
),
drop_signal AS (
  SELECT product_id, 'warning' AS level,
         jsonb_build_object(
           'recent', round(recent, 2)::float8,
           'earlier', round(earlier, 2)::float8,
           'dropPercent', round((1 - recent / earlier) * 100)::float8
         ) AS metric
  FROM trend
  WHERE earlier > 0 AND recent IS NOT NULL AND recent <= earlier * $3
),
idle_signal AS (
  SELECT product_id, 'warning' AS level,
         jsonb_build_object(
           'days', to_jsonb(array_agg(to_char(day, 'YYYY-MM-DD') ORDER BY day)),
           'kopecks', sum(ad_spend_kopecks)::int
         ) AS metric
  FROM win WHERE ad_spend_kopecks > 0 AND units_sold = 0
  GROUP BY product_id
),
signals AS (
  SELECT 'stock' AS kind, level, product_id, metric FROM stock_signal
  UNION ALL SELECT 'sales-drop', level, product_id, metric FROM drop_signal
  UNION ALL SELECT 'ad-no-sales', level, product_id, metric FROM idle_signal
)
SELECT s.kind, s.level, s.product_id AS "productId", p.store_id AS "storeId",
       p.sku, p.name AS "productName", st.name AS "storeName", s.metric,
       to_char((SELECT b.as_of FROM bounds b), 'YYYY-MM-DD') AS "asOf"
FROM signals s
JOIN products p ON p.id = s.product_id
JOIN stores st ON st.id = p.store_id
ORDER BY CASE s.level WHEN 'critical' THEN 0 ELSE 1 END,
         coalesce((s.metric->>'daysLeft')::numeric, 9999),
         s.product_id, s.kind
`

const number = (value: number) =>
  value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })

const rubles = (kopecks: number) => number(kopecks / 100)

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

// '2026-01-02' → '2 января'. Год не показываем: все дни внутри одной недели.
const dayLabel = (iso: string) => {
  const [, month, day] = iso.split('-')
  return Number(day) + ' ' + MONTHS[Number(month) - 1]
}

const plural = (value: number, forms: [string, string, string]) => {
  if (!Number.isInteger(value)) return forms[1]
  const abs = Math.abs(value)
  if (abs % 10 === 1 && abs % 100 !== 11) return forms[0]
  if (abs % 10 >= 2 && abs % 10 <= 4 && (abs % 100 < 10 || abs % 100 >= 20)) return forms[1]
  return forms[2]
}

export function describe(row: SignalRow) {
  const { metric } = row
  if (row.kind === 'stock') {
    if (metric.daysLeft === null || metric.daysLeft === undefined) {
      return `Нет продаж за неделю — прогноз запаса не построить. На складе ${metric.stockUnits} шт.`
    }
    if (metric.stockUnits === 0) {
      return `Товар закончился: на складе 0 шт. при темпе ${number(metric.rate ?? 0)} шт. в день.`
    }
    const days = metric.daysLeft
    return `Запаса на ${number(days)} ${plural(days, ['день', 'дня', 'дней'])}` +
      ` — осталось ${metric.stockUnits} шт. при темпе ${number(metric.rate ?? 0)} шт. в день.`
  }
  if (row.kind === 'sales-drop') {
    return `Продажи упали на ${number(metric.dropPercent ?? 0)}% — последние 3 дня` +
      ` по ${number(metric.recent ?? 0)} шт. против ${number(metric.earlier ?? 0)} шт. до этого.`
  }
  const listed = (metric.days ?? []).map(dayLabel).join(', ')
  return `Реклама крутилась без продаж: ${listed}. Впустую ${rubles(metric.kopecks ?? 0)} ₽.`
}

export const fingerprint = (row: SignalRow) =>
  `${row.kind}:${row.productId}:${row.asOf}:${JSON.stringify(row.metric)}`

export type CollectedSignal = SignalRow & { text: string; fingerprint: string; isNew: boolean }

// Вынесено из маршрута, чтобы «Штаб агентов» переиспользовал расчёт,
// а не заводил вторую копию того же SQL.
export async function collectSignals(db: Pool): Promise<CollectedSignal[]> {
  const { rows } = await db.query<SignalRow>(SIGNALS_SQL,
    [CRITICAL_DAYS, WARNING_DAYS, DROP_RATIO])
  const seen = await db.query<{ product_id: number; signal: string; fingerprint: string }>(
    'SELECT product_id, signal, fingerprint FROM oked34_director_seen')
  const known = new Map(seen.rows.map(r => [r.product_id + '/' + r.signal, r.fingerprint]))
  return rows.map(row => ({
    ...row,
    text: describe(row),
    fingerprint: fingerprint(row),
    isNew: known.get(row.productId + '/' + row.kind) !== fingerprint(row),
  }))
}

export default {
  title: "Утренний директор",
  department: 'ai-agents',
  async register(api, db) {
    const collect = () => collectSignals(db)

    api.get('/summary', async () => {
      const signals = await collect()
      const { rows } = await db.query<{ asOf: string | null }>(
        `SELECT to_char(max(day), 'YYYY-MM-DD') AS "asOf" FROM daily_metrics`)
      return {
        asOf: rows[0]?.asOf ?? null,
        quiet: signals.every(signal => !signal.isNew),
        signals: signals.map(({ fingerprint: _fingerprint, ...signal }) => signal),
      }
    })

    api.post<{ Body: Record<string, never> }>('/ack', {
      schema: { body: { type: 'object', additionalProperties: false, properties: {} } },
    }, async () => {
      const signals = await collect()
      for (const signal of signals) {
        await db.query(`INSERT INTO oked34_director_seen (product_id, signal, fingerprint)
          VALUES ($1, $2, $3)
          ON CONFLICT (product_id, signal)
          DO UPDATE SET fingerprint = excluded.fingerprint, seen_at = now()`,
        [signal.productId, signal.kind, signal.fingerprint])
      }
      return { acknowledged: signals.length }
    })
  },
} satisfies CourseModule
