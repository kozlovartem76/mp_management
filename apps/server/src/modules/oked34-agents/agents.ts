import type { Pool } from 'pg'
import { collectSignals, type CollectedSignal } from '../oked34-director'

// ── Кто есть кто ──────────────────────────────────────────────────────────────

export type AgentId = 'fin-director' | 'morning-director' | 'ad-auditor'

export type Agent = {
  id: AgentId
  name: string
  role: string
  duty: string
  level: number
  reportsTo: AgentId | null
  accent: string
}

export const AGENTS: Agent[] = [
  {
    id: 'fin-director',
    name: 'Финансовый директор',
    role: 'Координатор',
    duty: 'Начинает обход, считает деньги под риском и подводит итог дня.',
    level: 0,
    reportsTo: null,
    accent: '#404fec',
  },
  {
    id: 'morning-director',
    name: 'Утренний директор',
    role: 'Дежурный по магазину',
    duty: 'Собирает сигналы по остаткам, продажам и рекламе. Фиксирует факт, причину не ищет.',
    level: 1,
    reportsTo: 'fin-director',
    accent: '#17964b',
  },
  {
    id: 'ad-auditor',
    name: 'Аудитор рекламы',
    role: 'Разбор причин',
    duty: 'По переданному товару находит, почему реклама не окупается, и называет ошибку.',
    level: 2,
    reportsTo: 'morning-director',
    accent: '#c07a09',
  },
]

// ── Регламенты: кто кого и при каком условии дёргает ──────────────────────────

export type RuleId = 'R1' | 'R2' | 'R3'

export type Rule = {
  id: RuleId
  from: AgentId
  to: AgentId
  when: string
  reason: string
}

export const RULES: Rule[] = [
  {
    id: 'R1',
    from: 'fin-director',
    to: 'morning-director',
    when: 'При каждом обходе',
    reason: 'День начинается со сводки по остаткам, продажам и рекламе.',
  },
  {
    id: 'R2',
    from: 'morning-director',
    to: 'ad-auditor',
    when: 'В сводке есть сигнал по рекламе или падению продаж',
    reason: 'Утренний директор фиксирует факт, но не ищет причину — передаёт товар аудитору.',
  },
  {
    id: 'R3',
    from: 'fin-director',
    to: 'ad-auditor',
    when: 'Реклама крутится на товаре с нулевым остатком',
    reason: 'Это прямой слив бюджета, финдиректор не ждёт утреннюю сводку.',
  },
]

// ── Что агенты возвращают ─────────────────────────────────────────────────────

export type Finding = {
  level: 'critical' | 'warning'
  productId: number | null
  title: string
  detail: string
  advice?: string
  riskKopecks?: number
}

export type AgentNode = {
  agentId: AgentId
  status: 'done' | 'idle'
  calledBy: (RuleId | 'start')[]
  summary: string
  findings: Finding[]
}

export type Call = {
  ruleId: RuleId
  from: AgentId
  to: AgentId
  fired: boolean
  note: string
  subjects: string[]
}

export type RunResult = {
  asOf: string | null
  calls: Call[]
  nodes: AgentNode[]
  totals: { wastedKopecks: number; lostRevenueKopecks: number; riskKopecks: number }
  verdict: string
}

const ACOS_LIMIT = 0.1
const AD_GROWTH = 1.2

type DiagnosisRow = {
  code: 'empty-stock' | 'no-sales-days' | 'high-acos' | 'ad-growth'
  level: 'critical' | 'warning'
  productId: number
  sku: string
  productName: string
  storeName: string
  riskKopecks: number
  payload: {
    days?: string[]
    kopecks?: number
    acos?: number
    ads?: number
    revenue?: number
    adsRecent?: number
    adsEarlier?: number
  }
}

// Окно и опорная дата те же, что у утреннего директора: иначе выводы не сойдутся.
const AUDIT_SQL = `
WITH bounds AS (SELECT max(day) AS as_of FROM daily_metrics),
win AS (
  SELECT m.product_id, m.day, m.units_sold, m.revenue_kopecks,
         m.ad_spend_kopecks, m.stock_units
  FROM daily_metrics m, bounds b
  WHERE m.day > b.as_of - 7 AND m.day <= b.as_of AND m.product_id = ANY($1::int[])
),
totals AS (
  SELECT product_id, sum(units_sold)::int AS units,
         sum(revenue_kopecks)::float8 AS revenue, sum(ad_spend_kopecks)::float8 AS ads
  FROM win GROUP BY product_id
),
empty_stock AS (
  SELECT product_id, array_agg(to_char(day, 'YYYY-MM-DD') ORDER BY day) AS days,
         sum(ad_spend_kopecks)::float8 AS kopecks
  FROM win WHERE ad_spend_kopecks > 0 AND stock_units = 0
  GROUP BY product_id
),
idle AS (
  SELECT product_id, array_agg(to_char(day, 'YYYY-MM-DD') ORDER BY day) AS days,
         sum(ad_spend_kopecks)::float8 AS kopecks
  FROM win WHERE ad_spend_kopecks > 0 AND units_sold = 0 AND stock_units > 0
  GROUP BY product_id
),
ranked AS (
  SELECT product_id, ad_spend_kopecks, revenue_kopecks,
         row_number() OVER (PARTITION BY product_id ORDER BY day DESC) AS rn
  FROM win
),
trend AS (
  SELECT product_id,
    avg(ad_spend_kopecks) FILTER (WHERE rn <= 3) AS ads_recent,
    avg(ad_spend_kopecks) FILTER (WHERE rn BETWEEN 4 AND 7) AS ads_earlier,
    avg(revenue_kopecks) FILTER (WHERE rn <= 3) AS rev_recent,
    avg(revenue_kopecks) FILTER (WHERE rn BETWEEN 4 AND 7) AS rev_earlier
  FROM ranked GROUP BY product_id
),
found AS (
  SELECT product_id, 'empty-stock' AS code, 'critical' AS level, kopecks AS risk,
         jsonb_build_object('days', to_jsonb(days), 'kopecks', kopecks) AS payload
  FROM empty_stock
  UNION ALL
  SELECT product_id, 'no-sales-days', 'warning', kopecks,
         jsonb_build_object('days', to_jsonb(days), 'kopecks', kopecks)
  FROM idle
  UNION ALL
  SELECT product_id, 'high-acos', 'warning', round((ads - revenue * $2)::numeric, 0)::float8,
         jsonb_build_object('acos', round((ads / revenue * 100)::numeric, 1)::float8,
                            'ads', ads, 'revenue', revenue)
  FROM totals WHERE revenue > 0 AND ads / revenue > $2
  UNION ALL
  SELECT product_id, 'ad-growth', 'warning',
         round(((ads_recent - ads_earlier) * 3)::numeric, 0)::float8,
         jsonb_build_object('adsRecent', round(ads_recent, 0)::float8,
                            'adsEarlier', round(ads_earlier, 0)::float8)
  FROM trend
  WHERE ads_earlier > 0 AND ads_recent > ads_earlier * $3
    AND rev_recent IS NOT NULL AND rev_earlier IS NOT NULL AND rev_recent <= rev_earlier
)
SELECT f.code, f.level, f.product_id AS "productId", p.sku,
       p.name AS "productName", s.name AS "storeName",
       f.risk AS "riskKopecks", f.payload
FROM found f
JOIN products p ON p.id = f.product_id
JOIN stores s ON s.id = p.store_id
ORDER BY CASE f.level WHEN 'critical' THEN 0 ELSE 1 END, f.risk DESC, f.product_id, f.code
`

// Товары, по которым реклама крутится при нулевом остатке. Условие регламента R3.
const EMPTY_STOCK_SQL = `
WITH bounds AS (SELECT max(day) AS as_of FROM daily_metrics)
SELECT DISTINCT m.product_id AS "productId", p.name AS "productName"
FROM daily_metrics m
JOIN products p ON p.id = m.product_id
CROSS JOIN bounds b
WHERE m.day > b.as_of - 7 AND m.day <= b.as_of
  AND m.ad_spend_kopecks > 0 AND m.stock_units = 0
ORDER BY 1
`

// Упущенная выручка в день по товарам, которые кончились: темп продаж × средняя цена.
const LOST_SQL = `
WITH bounds AS (SELECT max(day) AS as_of FROM daily_metrics),
win AS (
  SELECT m.* FROM daily_metrics m, bounds b
  WHERE m.day > b.as_of - 7 AND m.day <= b.as_of
),
totals AS (
  SELECT product_id, sum(units_sold)::float8 AS units, count(*)::float8 AS observed,
         sum(revenue_kopecks)::float8 AS revenue
  FROM win GROUP BY product_id
),
latest AS (
  SELECT DISTINCT ON (product_id) product_id, stock_units
  FROM win ORDER BY product_id, day DESC
)
SELECT t.product_id AS "productId", p.name AS "productName",
       round((t.units / t.observed * (t.revenue / t.units))::numeric, 0)::float8 AS "perDayKopecks"
FROM totals t
JOIN latest l USING (product_id)
JOIN products p ON p.id = t.product_id
WHERE l.stock_units = 0 AND t.units > 0
ORDER BY 3 DESC
`

const rubles = (kopecks: number) =>
  Math.round(kopecks / 100).toLocaleString('ru-RU')

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

const dayLabel = (iso: string) => {
  const [, month, day] = iso.split('-')
  return Number(day) + ' ' + MONTHS[Number(month) - 1]
}

const listNames = (names: string[]) => {
  const unique = [...new Set(names)]
  return unique.length > 2
    ? unique.slice(0, 2).join(', ') + ' и ещё ' + (unique.length - 2)
    : unique.join(', ')
}

// ── Агент: аудитор рекламы ────────────────────────────────────────────────────

export function explain(row: DiagnosisRow): Finding {
  const where = `${row.productName} · ${row.storeName}`
  const base = { level: row.level, productId: row.productId, riskKopecks: row.riskKopecks }
  if (row.code === 'empty-stock') {
    const days = (row.payload.days ?? []).map(dayLabel).join(', ')
    return {
      ...base,
      title: `${where}: реклама на пустом складе`,
      detail: `${days} — показы шли при нулевом остатке, потрачено ${rubles(row.payload.kopecks ?? 0)} ₽.`,
      advice: 'Остановить кампанию до поставки: каждый день показов уходит в ноль.',
    }
  }
  if (row.code === 'no-sales-days') {
    const days = (row.payload.days ?? []).map(dayLabel).join(', ')
    return {
      ...base,
      title: `${where}: показы без единой продажи`,
      detail: `${days} — товар был на складе, но ни одной продажи при расходе ${rubles(row.payload.kopecks ?? 0)} ₽.` +
        ' Дело не в наличии — не сработала карточка или ставка.',
      advice: 'Проверить первое фото и цену против соседей по выдаче, затем снизить ставку.',
    }
  }
  if (row.code === 'high-acos') {
    return {
      ...base,
      title: `${where}: ДРР ${(row.payload.acos ?? 0).toLocaleString('ru-RU')}%`,
      detail: `Реклама съела ${rubles(row.payload.ads ?? 0)} ₽ при выручке ${rubles(row.payload.revenue ?? 0)} ₽.` +
        ` Порог — ${ACOS_LIMIT * 100}%, перерасход ${rubles(row.riskKopecks)} ₽.`,
      advice: 'Срезать ставку до порога или вывести товар из кампании.',
    }
  }
  return {
    ...base,
    title: `${where}: расход растёт, выручка нет`,
    detail: `Последние 3 дня по ${rubles(row.payload.adsRecent ?? 0)} ₽ в день против` +
      ` ${rubles(row.payload.adsEarlier ?? 0)} ₽ ранее, а выручка не выросла.`,
    advice: 'Вернуть прежнюю ставку и сравнить результат через три дня.',
  }
}

export async function auditAds(db: Pool, productIds: number[]) {
  if (!productIds.length) return []
  const { rows } = await db.query<DiagnosisRow>(AUDIT_SQL,
    [[...new Set(productIds)], ACOS_LIMIT, AD_GROWTH])
  return rows
}

// ── Оркестратор: исполняет регламенты и пишет журнал ──────────────────────────

const AD_KINDS = new Set(['ad-no-sales', 'sales-drop'])

export async function runHeadquarters(db: Pool): Promise<RunResult> {
  const { rows: asOfRows } = await db.query<{ asOf: string | null }>(
    `SELECT to_char(max(day), 'YYYY-MM-DD') AS "asOf" FROM daily_metrics`)
  const asOf = asOfRows[0]?.asOf ?? null

  const calls: Call[] = []
  const calledBy = new Map<AgentId, (RuleId | 'start')[]>([['fin-director', ['start']]])
  const note = (agent: AgentId, rule: RuleId) =>
    calledBy.set(agent, [...(calledBy.get(agent) ?? []), rule])

  // R1 — финдиректор всегда поднимает утреннего директора.
  note('morning-director', 'R1')
  const signals = await collectSignals(db)
  calls.push({
    ruleId: 'R1', from: 'fin-director', to: 'morning-director', fired: true,
    note: `Сводка собрана: сигналов ${signals.length}.`, subjects: [],
  })

  // R2 — утренний директор передаёт аудитору товары с проблемой рекламы.
  const handed = signals.filter(signal => AD_KINDS.has(signal.kind))
  const r2Fired = handed.length > 0
  calls.push({
    ruleId: 'R2', from: 'morning-director', to: 'ad-auditor', fired: r2Fired,
    note: r2Fired
      ? `Передан${handed.length > 1 ? 'ы товары' : ' товар'}: ${listNames(handed.map(s => s.productName))}.`
      : 'В сводке нет сигналов по рекламе и падению продаж — передавать нечего.',
    subjects: handed.map(signal => signal.productName),
  })
  if (r2Fired) note('ad-auditor', 'R2')

  // R3 — финдиректор сам зовёт аудитора на прямой слив бюджета.
  const { rows: drains } = await db.query<{ productId: number; productName: string }>(EMPTY_STOCK_SQL)
  const r3Fired = drains.length > 0
  calls.push({
    ruleId: 'R3', from: 'fin-director', to: 'ad-auditor', fired: r3Fired,
    note: r3Fired
      ? `Реклама идёт на пустом складе: ${listNames(drains.map(d => d.productName))}.`
      : 'Товаров с рекламой при нулевом остатке нет.',
    subjects: drains.map(drain => drain.productName),
  })
  if (r3Fired) note('ad-auditor', 'R3')

  const subjects = [...handed.map(signal => signal.productId), ...drains.map(drain => drain.productId)]
  const diagnoses = await auditAds(db, subjects)
  const auditFindings = diagnoses.map(explain)

  const { rows: lost } = await db.query<{ productName: string; perDayKopecks: number }>(LOST_SQL)
  const wastedKopecks = diagnoses
    .filter(row => row.code === 'empty-stock' || row.code === 'no-sales-days')
    .reduce((sum, row) => sum + row.riskKopecks, 0)
  const lostRevenueKopecks = lost.reduce((sum, row) => sum + row.perDayKopecks, 0)
  const riskKopecks = wastedKopecks + lostRevenueKopecks

  const finFindings: Finding[] = []
  if (wastedKopecks > 0) {
    finFindings.push({
      level: 'critical', productId: null,
      title: `Реклама без отдачи — ${rubles(wastedKopecks)} ₽`,
      detail: 'Сумма по диагнозам аудитора: показы на пустом складе и дни без продаж.',
      advice: 'Выключить кампании по названным товарам сегодня.',
      riskKopecks: wastedKopecks,
    })
  }
  for (const row of lost) {
    finFindings.push({
      level: 'critical', productId: null,
      title: `${row.productName}: упускаем ${rubles(row.perDayKopecks)} ₽ в день`,
      detail: 'Товар закончился, а спрос на него остался. Считано как темп продаж × средняя цена.',
      advice: 'Ускорить поставку или поднять приоритет заказа.',
      riskKopecks: row.perDayKopecks,
    })
  }

  const verdict = riskKopecks > 0
    ? `Под риском ${rubles(riskKopecks)} ₽ в день: ${rubles(wastedKopecks)} ₽ уходит в рекламу без отдачи,` +
      ` ещё ${rubles(lostRevenueKopecks)} ₽ теряем на товарах, которых нет на складе.`
    : 'Денег под риском нет: реклама окупается, товары на складе.'

  const nodes: AgentNode[] = [
    {
      agentId: 'fin-director',
      status: 'done',
      calledBy: calledBy.get('fin-director') ?? [],
      summary: verdict,
      findings: finFindings,
    },
    {
      agentId: 'morning-director',
      status: 'done',
      calledBy: calledBy.get('morning-director') ?? [],
      summary: signals.length
        ? `Сигналов в сводке: ${signals.length}. Из них по рекламе и продажам — ${handed.length}.`
        : 'Сводка чистая: сегодня ничего не требует решения.',
      findings: signals.map(signal => ({
        level: signal.level, productId: signal.productId,
        title: `${signal.productName} · ${signal.storeName}`,
        detail: signal.text,
      })),
    },
    {
      agentId: 'ad-auditor',
      status: r2Fired || r3Fired ? 'done' : 'idle',
      calledBy: calledBy.get('ad-auditor') ?? [],
      summary: r2Fired || r3Fired
        ? `Разобрано товаров: ${new Set(diagnoses.map(d => d.productId)).size}. Диагнозов: ${diagnoses.length}.`
        : 'Сегодня не вызывали: поводов по регламентам не нашлось.',
      findings: auditFindings,
    },
  ]

  return {
    asOf, calls, nodes,
    totals: { wastedKopecks, lostRevenueKopecks, riskKopecks },
    verdict,
  }
}

export type { CollectedSignal }
