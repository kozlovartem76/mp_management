import type { Pool } from 'pg'
import type {
  CalendarDay, CashGap, PaymentCalendar, PaymentStatus, PlannedPayment,
} from '@mp/core'

const kopecks = (value: string | number | null) => Number(value ?? 0)
const day = 86_400_000
const asDate = (value: string) => Date.parse(value + 'T00:00:00Z')
const between = (from: string, to: string) => Math.round((asDate(to) - asDate(from)) / day)
const money = (value: number) =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' }).format(value / 100)
const dayLabel = (value: string) =>
  new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(asDate(value)))

// Займы и вывод прибыли — финансовая деятельность, всё остальное операционная.
const financing = ['loan_in', 'loan_out', 'owner_draw']

const fields = `payment.id, payment.counterparty, payment.item_code AS "itemCode",
  item.name AS "itemName", payment.direction,
  to_char(payment.due_on, 'YYYY-MM-DD') AS "dueOn",
  payment.amount_kopecks AS amount, payment.status,
  to_char(payment.paid_on, 'YYYY-MM-DD') AS "paidOn", payment.note`

type PaymentRow = Omit<PlannedPayment, 'amountKopecks' | 'daysLeft'> & { amount: string }
const toPayment = (row: PaymentRow, asOf: string): PlannedPayment => ({
  id: Number(row.id),
  counterparty: row.counterparty,
  itemCode: row.itemCode,
  itemName: row.itemName,
  direction: row.direction,
  dueOn: row.dueOn,
  amountKopecks: kopecks(row.amount),
  status: row.status,
  paidOn: row.paidOn,
  note: row.note,
  daysLeft: between(asOf, row.dueOn),
})

/** «Сегодня» берём из данных, а не из системных часов: учебные данные стоят в прошлом. */
export async function latestDay(db: Pool) {
  const result = await db.query<{ day: string | null }>(
    `SELECT to_char(max(day), 'YYYY-MM-DD') AS day FROM finance_reports_cashflows`)
  return result.rows[0]?.day ?? new Date().toISOString().slice(0, 10)
}

async function balanceOn(db: Pool, asOf: string) {
  const result = await db.query<{ amount: string }>(`
    SELECT (
      coalesce((SELECT amount_kopecks FROM finance_reports_opening_balance WHERE id = 1), 0)
      + coalesce((SELECT sum(CASE WHEN direction = 'in' THEN amount_kopecks ELSE -amount_kopecks END)
                  FROM finance_reports_cashflows WHERE day <= $1::date), 0)
    )::bigint AS amount`, [asOf])
  return kopecks(result.rows[0]?.amount ?? 0)
}

async function settings(db: Pool) {
  const result = await db.query<{ safety: string }>(
    'SELECT safety_kopecks AS safety FROM finance_reports_settings WHERE id = 1')
  return kopecks(result.rows[0]?.safety ?? 0)
}

export async function readPayment(db: Pool, id: number, asOf: string) {
  const result = await db.query<PaymentRow>(`SELECT ${fields}
    FROM finance_reports_payments AS payment
    JOIN finance_reports_items AS item ON item.code = payment.item_code
    WHERE payment.id = $1`, [id])
  const row = result.rows[0]
  return row ? toPayment(row, asOf) : null
}

/**
 * Прогноз остатка по дням вперёд.
 * В прогноз идут только планы со статусом planned: оплаченный платёж уже стал
 * движением денег и учтён в остатке, второй раз его списывать нельзя.
 */
export async function paymentCalendar(db: Pool, requested?: string): Promise<PaymentCalendar> {
  const asOf = requested ?? await latestDay(db)
  const [balanceKopecks, safetyKopecks] = await Promise.all([balanceOn(db, asOf), settings(db)])
  const result = await db.query<PaymentRow>(`SELECT ${fields}
    FROM finance_reports_payments AS payment
    JOIN finance_reports_items AS item ON item.code = payment.item_code
    WHERE payment.status <> 'cancelled'
    ORDER BY payment.due_on, payment.id`, [])
  const all = result.rows.map(row => toPayment(row, asOf))
  // В прогноз идут только планы: оплаченный платёж уже стал движением денег,
  // он учтён в остатке, и списывать его второй раз нельзя.
  const payments = all.filter(payment => payment.status === 'planned')
  const paid = all.filter(payment => payment.status === 'paid')
    .sort((left, right) => (right.paidOn ?? '').localeCompare(left.paidOn ?? ''))
    .slice(0, 10)

  // Просроченное нельзя просто показать: эти деньги нужны сегодня, иначе остаток завышен.
  const dayOf = (payment: PlannedPayment) => payment.dueOn < asOf ? asOf : payment.dueOn
  const schedule = new Map<string, PlannedPayment[]>()
  for (const payment of payments) {
    const key = dayOf(payment)
    schedule.set(key, [...(schedule.get(key) ?? []), payment])
  }

  const forecast = (skip?: number) => {
    let balance = balanceKopecks
    return [...schedule.keys()].sort().map(key => {
      const list = (schedule.get(key) ?? []).filter(payment => payment.id !== skip)
      const income = list.filter(p => p.direction === 'in').reduce((sum, p) => sum + p.amountKopecks, 0)
      const outcome = list.filter(p => p.direction === 'out').reduce((sum, p) => sum + p.amountKopecks, 0)
      balance += income - outcome
      return {
        day: key, inKopecks: income, outKopecks: outcome, balanceKopecks: balance,
        gap: balance < 0, low: balance >= 0 && balance < safetyKopecks,
        payments: list,
      } satisfies CalendarDay
    })
  }

  const days = forecast()
  const gap = buildGap(days, forecast)
  const upcoming = payments.filter(payment => payment.direction === 'out')
  const reminders = {
    overdue: payments.filter(payment => payment.daysLeft < 0),
    today: payments.filter(payment => payment.daysLeft === 0),
    week: payments.filter(payment => payment.daysLeft > 0 && payment.daysLeft <= 7),
    later: payments.filter(payment => payment.daysLeft > 7),
  }

  const warnings: string[] = []
  if (!payments.length) {
    warnings.push('Плановых платежей нет. Добавьте платёж, чтобы календарь считал остаток вперёд.')
  }
  if (reminders.overdue.length) {
    const total = reminders.overdue.reduce((sum, payment) => sum + payment.amountKopecks, 0)
    warnings.push(`Просрочено платежей: ${reminders.overdue.length} на ${money(total)}. Эти деньги нужны сегодня — они уже учтены в первом дне прогноза.`)
  }
  if (!gap && days.some(entry => entry.low)) {
    warnings.push(`Остаток опускается ниже подушки безопасности ${money(safetyKopecks)}. Разрыва нет, но запас на непредвиденное кончится.`)
  }
  if (balanceKopecks < safetyKopecks) {
    warnings.push(`Денег на ${dayLabel(asOf)} меньше подушки безопасности.`)
  }

  return {
    asOf, balanceKopecks, safetyKopecks, days, reminders, gap,
    nextPayment: upcoming[0] ?? null, paid, warnings,
  }
}

/**
 * Разрыв — первый день с отрицательным остатком. Глубина считается по самому
 * глубокому дню прогноза: занимать нужно столько, сколько не хватает в худший момент,
 * а не столько, сколько не хватило в первый день.
 */
function buildGap(
  days: CalendarDay[],
  forecast: (skip?: number) => CalendarDay[],
): CashGap | null {
  const first = days.find(entry => entry.gap)
  if (!first) return null
  const deepest = days.reduce((worst, entry) =>
    entry.balanceKopecks < worst.balanceKopecks ? entry : worst, days[0]!)
  const shortfallKopecks = -deepest.balanceKopecks

  // Двигать имеет смысл самый крупный платёж дня разрыва.
  const candidate = [...first.payments]
    .filter(payment => payment.direction === 'out')
    .sort((left, right) => right.amountKopecks - left.amountKopecks)[0]

  let movePaymentId: number | null = null
  let moveToDay: string | null = null
  if (candidate) {
    const without = forecast(candidate.id)
    // Ищем самый ранний день, после которого остатка хватит на этот платёж
    // и он не уведёт прогноз в минус ни в один из следующих дней.
    for (let index = 0; index < without.length; index++) {
      const entry = without[index]!
      if (entry.day <= candidate.dueOn) continue
      const tail = without.slice(index)
      const lowest = Math.min(...tail.map(item => item.balanceKopecks))
      if (lowest - candidate.amountKopecks >= 0) {
        movePaymentId = candidate.id
        moveToDay = entry.day
        break
      }
    }
  }

  const advice = !candidate
    ? `Не хватает ${money(shortfallKopecks)}. Поступлений в этот день нет — нужен займ или отсрочка.`
    : moveToDay
      ? `Перенесите платёж ${candidate.counterparty} (${money(candidate.amountKopecks)}) с ${dayLabel(candidate.dueOn)} на ${dayLabel(moveToDay)} — к этой дате денег хватит, и минуса не будет.`
      : `Переносом не закрыть: даже без платежа ${candidate.counterparty} денег не хватает. Нужны ${money(shortfallKopecks)} — займ, отсрочка у поставщика или ускорение выплаты маркетплейса.`

  return {
    day: first.day,
    shortfallKopecks,
    deepestDay: deepest.day,
    payments: first.payments,
    advice,
    movePaymentId,
    moveToDay,
  }
}

export type PaymentInput = {
  counterparty: string
  itemCode: string
  direction: 'in' | 'out'
  dueOn: string
  amountKopecks: number
  note?: string
}

export async function addPayment(db: Pool, input: PaymentInput, asOf: string) {
  const known = await db.query('SELECT 1 FROM finance_reports_items WHERE code = $1', [input.itemCode])
  if (!known.rowCount) return null
  const result = await db.query<{ id: number }>(`
    INSERT INTO finance_reports_payments
      (counterparty, item_code, direction, due_on, amount_kopecks, note, source)
    VALUES ($1, $2, $3, $4, $5, $6, 'manual') RETURNING id`,
  [input.counterparty.trim(), input.itemCode, input.direction, input.dueOn,
    input.amountKopecks, input.note?.trim() || null])
  return readPayment(db, Number(result.rows[0]!.id), asOf)
}

export type PaymentPatch = { status?: PaymentStatus; dueOn?: string }

/**
 * Правка плана: перенос срока и смена статуса. Отметка «оплачено» создаёт движение
 * денег, возврат в план — удаляет его. Всё идёт одной транзакцией: половина операции
 * развела бы календарь и ДДС навсегда.
 * Оплаченный платёж не переносим: факт задним числом не двигают.
 */
export async function updatePayment(db: Pool, id: number, patch: PaymentPatch, asOf: string) {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const current = await client.query<{
      status: PaymentStatus; cashflow_id: number | null; item_code: string
      direction: 'in' | 'out'; amount_kopecks: string; due_on: string; counterparty: string
    }>(`SELECT status, cashflow_id, item_code, direction, amount_kopecks,
        to_char(due_on, 'YYYY-MM-DD') AS due_on, counterparty
      FROM finance_reports_payments WHERE id = $1 FOR UPDATE`, [id])
    const payment = current.rows[0]
    if (!payment) {
      await client.query('ROLLBACK')
      return null
    }
    if (patch.dueOn) {
      if (payment.status === 'paid') {
        await client.query('ROLLBACK')
        return 'locked' as const
      }
      await client.query('UPDATE finance_reports_payments SET due_on = $2::date WHERE id = $1',
        [id, patch.dueOn])
      payment.due_on = patch.dueOn
    }
    const status = patch.status
    if (!status || payment.status === status) {
      await client.query('COMMIT')
      return readPayment(db, id, asOf)
    }

    if (status === 'paid') {
      // Оплата встаёт на дату срока, а не на «сегодня»: так ДДС остаётся сопоставим
      // с планом, а календарь не передвигает факт задним числом.
      const flow = await client.query<{ id: number }>(`
        INSERT INTO finance_reports_cashflows
          (store_id, item_code, day, direction, activity, amount_kopecks, source, note)
        VALUES (NULL, $1, $2::date, $3, $4, $5, 'manual', $6) RETURNING id`,
      [payment.item_code, payment.due_on, payment.direction,
        financing.includes(payment.item_code) ? 'financing' : 'operating',
        payment.amount_kopecks, 'Оплата по календарю: ' + payment.counterparty])
      await client.query(`UPDATE finance_reports_payments
        SET status = 'paid', paid_on = $2::date, cashflow_id = $3 WHERE id = $1`,
      [id, payment.due_on, flow.rows[0]!.id])
    } else {
      await client.query(`UPDATE finance_reports_payments
        SET status = $2, paid_on = NULL, cashflow_id = NULL WHERE id = $1`, [id, status])
      if (payment.cashflow_id) {
        await client.query('DELETE FROM finance_reports_cashflows WHERE id = $1', [payment.cashflow_id])
      }
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally { client.release() }
  return readPayment(db, id, asOf)
}

export async function removePayment(db: Pool, id: number) {
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const result = await client.query<{ cashflow_id: number | null }>(
      'DELETE FROM finance_reports_payments WHERE id = $1 RETURNING cashflow_id', [id])
    const removed = result.rows[0]
    if (removed?.cashflow_id) {
      await client.query('DELETE FROM finance_reports_cashflows WHERE id = $1', [removed.cashflow_id])
    }
    await client.query('COMMIT')
    return result.rowCount === 1
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally { client.release() }
}
