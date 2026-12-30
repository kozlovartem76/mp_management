import type { Pool } from 'pg'
import type {
  CardChange, CardSummary, CardTestResult, CardVersion,
  FunnelWindow, Guardrail, MetricComparison, TestVerdict,
} from '@mp/core'
import { proportionTest, requiredSample } from './stats'

// Пороги условий корректности. Вынесены сюда, чтобы правка порога была одной
// строкой и попадала и в расчёт, и в текст объяснения.
const MIN_IMPRESSIONS = 1000
const MIN_DAYS = 3
const AD_TOLERANCE = 0.3
const PRICE_TOLERANCE = 0.05
const MIN_EFFECT = 0.1

const rub = (kopecks: number) => Math.round(kopecks / 100).toLocaleString('ru-RU') + ' ₽'
const percent = (share: number) => (share * 100).toFixed(1).replace('.', ',') + ' %'
const signed = (share: number) => (share > 0 ? '+' : '−') + percent(Math.abs(share))
const count = (value: number) => value.toLocaleString('ru-RU')

// Падежи в сообщениях: «2 условия», но «5 условий» и «143 дня».
function plural(value: number, one: string, few: string, many: string) {
  const tail = value % 10
  const hundred = value % 100
  if (tail === 1 && hundred !== 11) return one
  if (tail >= 2 && tail <= 4 && (hundred < 12 || hundred > 14)) return few
  return many
}

/**
 * Воронка за окно. Показы и переходы — из таблицы модуля, заказы, выручка,
 * реклама и остаток — из ядра: дублировать продажи в своей таблице нельзя,
 * иначе два источника разойдутся при первой же правке фикстуры.
 */
export async function funnelWindow(
  db: Pool, productId: number, from: string, to: string,
): Promise<FunnelWindow> {
  const { rows } = await db.query(`
    WITH funnel AS (
      SELECT count(*)::int AS days,
        coalesce(sum(impressions), 0)::bigint AS impressions,
        coalesce(sum(card_opens), 0)::bigint AS opens,
        coalesce(sum(cart_adds), 0)::bigint AS carts
      FROM design_ab_funnel WHERE product_id = $1 AND day BETWEEN $2 AND $3
    ), sales AS (
      SELECT count(*)::int AS days,
        coalesce(sum(units_sold), 0)::bigint AS units,
        coalesce(sum(revenue_kopecks), 0)::bigint AS revenue,
        coalesce(sum(ad_spend_kopecks), 0)::bigint AS ads,
        min(stock_units)::int AS min_stock
      FROM daily_metrics WHERE product_id = $1 AND day BETWEEN $2 AND $3
    )
    SELECT greatest(funnel.days, sales.days) AS days, funnel.impressions, funnel.opens,
      funnel.carts, sales.units, sales.revenue, sales.ads, sales.min_stock
    FROM funnel CROSS JOIN sales`, [productId, from, to])

  const row = rows[0]
  const unitsSold = Number(row.units)
  const revenueKopecks = Number(row.revenue)
  return {
    from, to,
    days: row.days,
    impressions: Number(row.impressions),
    cardOpens: Number(row.opens),
    cartAdds: Number(row.carts),
    unitsSold,
    revenueKopecks,
    adSpendKopecks: Number(row.ads),
    minStockUnits: row.min_stock,
    // Цену храним только как выручку на штуку: отдельного поля цены в ядре нет.
    priceKopecks: unitsSold > 0 ? Math.round(revenueKopecks / unitsSold) : null,
  }
}

function perMille(value: number, impressions: number) {
  return impressions > 0 ? (value / impressions) * 1000 : null
}

function drift(before: number | null, after: number | null) {
  if (before === null || after === null || before === 0) return null
  return (after - before) / before
}

/**
 * Условия, при которых разницу нельзя приписать карточке. Цифры при сработавшей
 * проверке не прячем — меняется только вывод: пользователь должен видеть и то,
 * что получилось, и почему этому нельзя верить.
 */
export function guardrails(before: FunnelWindow, after: FunnelWindow): Guardrail[] {
  const list: Guardrail[] = []

  if (before.minStockUnits === 0 || after.minStockUnits === 0) {
    const where = before.minStockUnits === 0 && after.minStockUnits === 0 ? 'в обоих окнах'
      : before.minStockUnits === 0 ? 'в окне до публикации' : 'в окне после публикации'
    list.push({ code: 'stock_out',
      text: `Остаток доходил до нуля ${where}. Карточка не может продать то, чего нет на складе.` })
  }

  const adsBefore = perMille(before.adSpendKopecks, before.impressions)
  const adsAfter = perMille(after.adSpendKopecks, after.impressions)
  const adsDrift = drift(adsBefore, adsAfter)
  if (adsDrift !== null && Math.abs(adsDrift) > AD_TOLERANCE) {
    list.push({ code: 'ad_spike',
      text: `Расход рекламы на 1000 показов изменился на ${signed(adsDrift)}: `
        + `${rub(adsBefore!)} против ${rub(adsAfter!)}. Трафик стал другим по составу, а не карточка понятнее.` })
  }

  const priceDrift = drift(before.priceKopecks, after.priceKopecks)
  if (priceDrift !== null && Math.abs(priceDrift) > PRICE_TOLERANCE) {
    list.push({ code: 'price_change',
      text: `Средняя цена изменилась на ${signed(priceDrift)}: ${rub(before.priceKopecks!)} `
        + `против ${rub(after.priceKopecks!)}. Цена двигает показы и конверсию сильнее любого фото.` })
  }

  if (before.impressions < MIN_IMPRESSIONS || after.impressions < MIN_IMPRESSIONS) {
    list.push({ code: 'low_traffic',
      text: `Показов в окне меньше ${count(MIN_IMPRESSIONS)}: ${count(before.impressions)} до `
        + `и ${count(after.impressions)} после. На таком трафике разницу не отличить от случайной.` })
  }

  if (before.days < MIN_DAYS || after.days < MIN_DAYS) {
    list.push({ code: 'short_window',
      text: `Окно короче ${MIN_DAYS} дней: ${before.days} и ${after.days}. `
        + 'Недельный цикл спроса за такой срок не усредняется.' })
  }

  if (Math.abs(before.days - after.days) > 1) {
    list.push({ code: 'uneven_windows',
      text: `Окна разной длины: ${before.days} дней против ${after.days}. Сравнение несопоставимо.` })
  }

  return list
}

const METRICS = [
  { key: 'ctr', name: 'CTR в выдаче', hint: 'Главное фото, цена и заголовок',
    success: (w: FunnelWindow) => w.cardOpens, total: (w: FunnelWindow) => w.impressions },
  { key: 'cart', name: 'Конверсия в корзину', hint: 'Инфографика, характеристики, описание',
    success: (w: FunnelWindow) => w.cartAdds, total: (w: FunnelWindow) => w.cardOpens },
  { key: 'order', name: 'Конверсия в заказ', hint: 'Карточка целиком, цена и сроки доставки',
    success: (w: FunnelWindow) => w.unitsSold, total: (w: FunnelWindow) => w.cardOpens },
] as const

export function compareWindows(before: FunnelWindow, after: FunnelWindow): MetricComparison[] {
  return METRICS.map(metric => {
    const test = proportionTest(
      { successes: metric.success(before), total: metric.total(before) },
      { successes: metric.success(after), total: metric.total(after) },
    )
    return {
      key: metric.key, name: metric.name, hint: metric.hint,
      before: test.before, after: test.after, diff: test.diff, relative: test.relative,
      low: test.low, high: test.high, p: test.p, significant: test.significant,
    }
  })
}

/**
 * Вывод одной фразой и следующее действие. Денежный итог — выручка на 1000
 * показов, но p-значения у неё нет: это не доля, а отношение сумм. Поэтому
 * значимость берём с долей воронки, а деньги показываем как масштаб эффекта.
 */
function conclude(
  metrics: MetricComparison[], guards: Guardrail[], before: FunnelWindow, after: FunnelWindow,
): { verdict: TestVerdict; summary: string; nextStep: string } {
  const ctr = metrics.find(m => m.key === 'ctr')!
  const cart = metrics.find(m => m.key === 'cart')!
  const up = metrics.filter(m => m.significant && (m.diff ?? 0) > 0)
  const down = metrics.filter(m => m.significant && (m.diff ?? 0) < 0)

  if (guards.length) {
    return {
      verdict: 'blocked',
      summary: guards.length === 1
        ? 'Результат не засчитан: в эти дни менялось не только оформление карточки.'
        : `Результат не засчитан: нарушено ${guards.length} `
          + `${plural(guards.length, 'условие', 'условия', 'условий')} корректности.`,
      nextStep: 'Повторите проверку на окне без дефицита, со стабильной ценой и ровной рекламой.',
    }
  }

  if (ctr.significant && (ctr.diff ?? 0) > 0 && cart.significant && (cart.diff ?? 0) < 0) {
    return {
      verdict: 'mixed',
      summary: `Обложка стала заметнее: CTR ${percent(ctr.before!)} → ${percent(ctr.after!)}. `
        + `Но карточка перестала убеждать: в корзину ${percent(cart.before!)} → ${percent(cart.after!)}.`,
      nextStep: 'Обложку оставить, следующей версией переделать инфографику и первые экраны описания: '
        + 'люди заходят чаще, а ответов на свои вопросы не находят.',
    }
  }

  if (down.length && !up.length) {
    const worst = down.reduce((a, b) => ((a.diff ?? 0) <= (b.diff ?? 0) ? a : b))
    return {
      verdict: 'rollback',
      summary: `Версия хуже прежней. ${worst.name}: ${percent(worst.before!)} → `
        + `${percent(worst.after!)} (${signed(worst.relative!)}).`,
      nextStep: 'Вернуть предыдущую версию и проверять изменения по одному, а не пакетом.',
    }
  }

  if (up.length && !down.length) {
    const best = up.reduce((a, b) => ((a.relative ?? 0) >= (b.relative ?? 0) ? a : b))
    return {
      verdict: 'keep',
      summary: `Версия лучше прежней. ${best.name}: ${percent(best.before!)} → `
        + `${percent(best.after!)} (${signed(best.relative!)}).`,
      nextStep: 'Закрепить версию и перенести удачный приём на соседние карточки той же категории.',
    }
  }

  if (up.length && down.length) {
    return {
      verdict: 'mixed',
      summary: 'Часть шагов воронки выросла, часть просела — изменение сработало неоднозначно.',
      nextStep: 'Разделить правки на отдельные версии и проверить их по очереди.',
    }
  }

  // Ничего значимого. Считаем, сколько показов не хватает, и честно говорим,
  // достижимо ли это на текущем трафике вообще.
  const needed = ctr.before !== null ? requiredSample(ctr.before, MIN_EFFECT) : null
  const perDay = after.days > 0 ? after.impressions / after.days : 0
  const missing = needed !== null ? Math.max(0, needed - after.impressions) : null
  const days = missing !== null && perDay > 0 ? Math.ceil(missing / perDay) : null
  const summary = `Разница в пределах шума: CTR ${percent(ctr.before!)} → ${percent(ctr.after!)}, `
    + `p = ${ctr.p!.toFixed(2).replace('.', ',')}. Делать выводы рано.`
  if (days === null) {
    return { verdict: 'inconclusive', summary,
      nextStep: 'Накопите показы и повторите проверку: данных пока не хватает даже на оценку.' }
  }
  return {
    verdict: 'inconclusive', summary,
    nextStep: days > 30
      ? `Чтобы заметить изменение в 10 %, нужно ${count(needed!)} показов на окно — при нынешних `
        + `${count(Math.round(perDay))} в день это ${days} ${plural(days, 'день', 'дня', 'дней')}. `
        + 'На таком трафике оформление карточки так не проверить: сравнивайте товары '
        + 'с большим потоком или меняйте карточку смелее.'
      : `Подождите ещё около ${days} ${plural(days, 'дня', 'дней', 'дней')}: `
        + `до надёжного вывода не хватает ${count(missing!)} показов.`,
  }
}

export async function cards(db: Pool): Promise<CardSummary[]> {
  const { rows } = await db.query(`
    SELECT product.id AS "productId", product.store_id AS "storeId", store.name AS "storeName",
      product.sku, product.name AS "productName",
      coalesce(funnel.impressions, 0)::bigint AS impressions,
      coalesce(funnel.opens, 0)::bigint AS opens,
      (SELECT count(*) FROM design_ab_versions AS version
        WHERE version.product_id = product.id)::int AS versions,
      (SELECT test.id FROM design_ab_tests AS test
        JOIN design_ab_versions AS version ON version.id = test.version_id
        WHERE version.product_id = product.id
        ORDER BY version.published_on DESC, test.id DESC LIMIT 1) AS "testId"
    FROM products AS product
    JOIN stores AS store ON store.id = product.store_id
    LEFT JOIN (
      SELECT product_id, sum(impressions) AS impressions, sum(card_opens) AS opens
      FROM design_ab_funnel GROUP BY product_id
    ) AS funnel ON funnel.product_id = product.id
    ORDER BY product.store_id, product.id`)

  return rows.map(row => {
    const impressions = Number(row.impressions)
    const cardOpens = Number(row.opens)
    return {
      productId: row.productId, storeId: row.storeId, storeName: row.storeName,
      sku: row.sku, productName: row.productName,
      impressions, cardOpens,
      ctr: impressions > 0 ? cardOpens / impressions : null,
      versions: row.versions, testId: row.testId,
    }
  })
}

const VERSION_COLUMNS = `id, product_id AS "productId", version_no AS "versionNo",
  to_char(published_on, 'YYYY-MM-DD') AS "publishedOn", hypothesis, author, changes`

export async function versions(db: Pool, productId?: number): Promise<CardVersion[]> {
  const { rows } = await db.query<CardVersion>(`SELECT ${VERSION_COLUMNS}
    FROM design_ab_versions WHERE $1::int IS NULL OR product_id = $1
    ORDER BY product_id, version_no DESC`, [productId ?? null])
  return rows
}

export async function addVersion(db: Pool, input: {
  productId: number; publishedOn: string; hypothesis: string; author: string; changes: CardChange[]
}): Promise<CardVersion> {
  const { rows } = await db.query<CardVersion>(`
    INSERT INTO design_ab_versions (product_id, version_no, published_on, hypothesis, author, changes)
    VALUES ($1, (SELECT coalesce(max(version_no), 0) + 1 FROM design_ab_versions WHERE product_id = $1),
      $2, $3, $4, $5)
    RETURNING ${VERSION_COLUMNS}`,
  [input.productId, input.publishedOn, input.hypothesis.trim(), input.author.trim(), input.changes])
  return rows[0]!
}

export async function testResult(db: Pool, testId: number): Promise<CardTestResult | null> {
  const { rows } = await db.query(`
    SELECT test.id, test.version_id AS "versionId",
      to_char(test.before_from, 'YYYY-MM-DD') AS "beforeFrom",
      to_char(test.before_to, 'YYYY-MM-DD') AS "beforeTo",
      to_char(test.after_from, 'YYYY-MM-DD') AS "afterFrom",
      to_char(test.after_to, 'YYYY-MM-DD') AS "afterTo",
      version.product_id AS "productId", version.version_no AS "versionNo",
      to_char(version.published_on, 'YYYY-MM-DD') AS "publishedOn",
      version.hypothesis, version.author, version.changes,
      store.name AS "storeName", product.sku, product.name AS "productName"
    FROM design_ab_tests AS test
    JOIN design_ab_versions AS version ON version.id = test.version_id
    JOIN products AS product ON product.id = version.product_id
    JOIN stores AS store ON store.id = product.store_id
    WHERE test.id = $1`, [testId])
  if (!rows.length) return null
  const row = rows[0]

  const [before, after] = await Promise.all([
    funnelWindow(db, row.productId, row.beforeFrom, row.beforeTo),
    funnelWindow(db, row.productId, row.afterFrom, row.afterTo),
  ])
  const metrics = compareWindows(before, after)
  const guards = guardrails(before, after)
  const { verdict, summary, nextStep } = conclude(metrics, guards, before, after)

  return {
    id: row.id,
    version: {
      id: row.versionId, productId: row.productId, versionNo: row.versionNo,
      publishedOn: row.publishedOn, hypothesis: row.hypothesis,
      author: row.author, changes: row.changes,
    },
    storeName: row.storeName, sku: row.sku, productName: row.productName,
    before, after, metrics,
    revenuePerMilleBefore: perMille(before.revenueKopecks, before.impressions),
    revenuePerMilleAfter: perMille(after.revenueKopecks, after.impressions),
    guardrails: guards, verdict, summary, nextStep,
  }
}

export async function tests(db: Pool) {
  const { rows } = await db.query(`
    SELECT test.id, version.product_id AS "productId", version.version_no AS "versionNo",
      to_char(version.published_on, 'YYYY-MM-DD') AS "publishedOn",
      version.hypothesis, product.sku, product.name AS "productName", store.name AS "storeName"
    FROM design_ab_tests AS test
    JOIN design_ab_versions AS version ON version.id = test.version_id
    JOIN products AS product ON product.id = version.product_id
    JOIN stores AS store ON store.id = product.store_id
    ORDER BY version.published_on DESC, test.id`)
  return rows
}
