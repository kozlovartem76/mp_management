import { expect, test } from 'vitest'
import type { CashflowReport, PaymentCalendar, PlannedPayment } from '@mp/core'
import { testServer } from '../../testing'

const base = '/api/v1/modules/finance-reports'
// DELETE тоже идёт с телом: сервер требует JSON-заголовок на любом не-GET,
// а Fastify отвергает пустое тело при таком заголовке.
const empty = {}
const find = (calendar: PaymentCalendar, counterparty: string): PlannedPayment => {
  const all = Object.values(calendar.reminders).flat()
  const payment = all.find(item => item.counterparty.includes(counterparty))
  if (!payment) throw new Error('Нет планового платежа: ' + counterparty)
  return payment
}
const calendar = async (api: Awaited<ReturnType<typeof testServer>>['api']) => {
  const result = await api.inject(base + '/calendar')
  expect(result.statusCode).toBe(200)
  return result.json() as PaymentCalendar
}

test('«сегодня» берётся из данных, а остаток продолжает ДДС', async () => {
  const { api, close } = await testServer()
  try {
    const report = await calendar(api)
    // Последний день, когда в учебных данных двигались деньги.
    expect(report.asOf).toBe('2026-01-28')
    expect(report.safetyKopecks).toBe(5000000)

    const cash: CashflowReport = (await api.inject(base + '/cashflow')).json()
    expect(report.balanceKopecks).toBe(cash.closingKopecks)
  } finally { await close() }
})

test('прогноз идёт нарастающим итогом и включает просроченное в первый день', async () => {
  const { api, close } = await testServer()
  try {
    const report = await calendar(api)
    const [first] = report.days
    // Просроченный платёж 26.01 и платёж 28.01 вместе ложатся на первый день прогноза.
    expect(first!.day).toBe('2026-01-28')
    expect(first!.outKopecks).toBe(1800000 + 500000)
    expect(first!.balanceKopecks).toBe(report.balanceKopecks - 2300000)

    let running = report.balanceKopecks
    for (const entry of report.days) {
      running += entry.inKopecks - entry.outKopecks
      expect(entry.balanceKopecks, entry.day).toBe(running)
      expect(entry.gap, entry.day).toBe(entry.balanceKopecks < 0)
      // Ниже подушки и минус — разные состояния, одновременно их не бывает.
      expect(entry.low && entry.gap, entry.day).toBe(false)
    }
    expect(report.days.some(entry => entry.low)).toBe(true)
  } finally { await close() }
})

test('кассовый разрыв назван датой, глубиной и платежом, который стоит подвинуть', async () => {
  const { api, close } = await testServer()
  try {
    const report = await calendar(api)
    const gap = report.gap!
    expect(gap).not.toBeNull()
    expect(gap.day).toBe('2026-02-03')
    // Глубина — худший день прогноза, а не минус первого дня.
    expect(gap.deepestDay).toBe('2026-02-05')
    expect(gap.shortfallKopecks).toBe(8652325)
    expect(gap.payments).toHaveLength(1)
    expect(gap.payments[0]!.counterparty).toContain('Термо-Пласт')
    expect(gap.movePaymentId).toBe(gap.payments[0]!.id)
    expect(gap.moveToDay).toBe('2026-02-10')
    expect(gap.advice).toContain('10 февраля')
  } finally { await close() }
})

test('напоминания разложены по срокам и называют контрагента', async () => {
  const { api, close } = await testServer()
  try {
    const { reminders, nextPayment } = await calendar(api)
    expect(reminders.overdue).toHaveLength(1)
    expect(reminders.overdue[0]!.counterparty).toContain('Пластик-Про')
    expect(reminders.overdue[0]!.daysLeft).toBe(-2)
    expect(reminders.today).toHaveLength(1)
    expect(reminders.today[0]!.daysLeft).toBe(0)
    expect(reminders.week.every(item => item.daysLeft > 0 && item.daysLeft <= 7)).toBe(true)
    expect(reminders.later.every(item => item.daysLeft > 7)).toBe(true)
    // Оплаченный план в напоминания не попадает: он уже стал движением денег.
    expect(Object.values(reminders).flat().some(item => item.status !== 'planned')).toBe(false)
    expect(nextPayment!.counterparty).toContain('Пластик-Про')
  } finally { await close() }
})

test('новый платёж появляется в прогнозе и уменьшает остаток', async () => {
  const { api, close } = await testServer()
  try {
    const before = await calendar(api)
    const created = await api.inject({
      method: 'POST', url: base + '/payments',
      payload: {
        counterparty: 'ИП Коробков', itemCode: 'supplier_payment', direction: 'out',
        dueOn: '2026-02-18', amountKopecks: 250000, note: 'Упаковка',
      },
    })
    expect(created.statusCode).toBe(201)
    expect(created.json().id).toBeGreaterThan(0)

    const after = await calendar(api)
    expect(after.days.at(-1)!.balanceKopecks).toBe(before.days.at(-1)!.balanceKopecks - 250000)
    expect(find(after, 'Коробков').amountKopecks).toBe(250000)
  } finally { await close() }
})

test('отметка «оплачено» создаёт движение денег, а возврат в план его убирает', async () => {
  const { api, db, close } = await testServer()
  try {
    const before = await calendar(api)
    const overdue = find(before, 'Пластик-Про')
    const cashBefore: CashflowReport = (await api.inject(base + '/cashflow')).json()

    const paid = await api.inject({
      method: 'PATCH', url: base + '/payments/' + overdue.id, payload: { status: 'paid' },
    })
    expect(paid.statusCode).toBe(200)
    expect(paid.json().status).toBe('paid')
    // Оплата встаёт на дату срока, а не на «сегодня».
    expect(paid.json().paidOn).toBe('2026-01-26')

    const cashAfter: CashflowReport = (await api.inject(base + '/cashflow')).json()
    expect(cashAfter.closingKopecks).toBe(cashBefore.closingKopecks! - overdue.amountKopecks)
    const after = await calendar(api)
    expect(after.reminders.overdue).toHaveLength(0)
    // Оплаченный план виден отдельно: отметку можно отменить.
    expect(after.paid.some(item => item.id === overdue.id)).toBe(true)
    // Факт задним числом не двигают.
    const locked = await api.inject({
      method: 'PATCH', url: base + '/payments/' + overdue.id, payload: { dueOn: '2026-02-09' },
    })
    expect(locked.statusCode).toBe(409)
    expect(after.balanceKopecks).toBe(before.balanceKopecks - overdue.amountKopecks)

    // Возврат в план удаляет созданное движение, второй записи не остаётся.
    const back = await api.inject({
      method: 'PATCH', url: base + '/payments/' + overdue.id, payload: { status: 'planned' },
    })
    expect(back.statusCode).toBe(200)
    expect(back.json().paidOn).toBeNull()
    const restored: CashflowReport = (await api.inject(base + '/cashflow')).json()
    expect(restored.closingKopecks).toBe(cashBefore.closingKopecks)
    const flows = await db.query(
      "SELECT count(*)::int AS count FROM finance_reports_cashflows WHERE source = 'manual'")
    expect(flows.rows[0].count).toBe(0)
  } finally { await close() }
})

test('удаление платежа убирает его и из календаря, и из движения денег', async () => {
  const { api, close } = await testServer()
  try {
    const before = await calendar(api)
    const payment = find(before, 'Склад-Сити')
    await api.inject({ method: 'PATCH', url: base + '/payments/' + payment.id, payload: { status: 'paid' } })

    // Сервер требует JSON-заголовок на любом не-GET запросе, даже без тела.
    const removed = await api.inject({
      method: 'DELETE', url: base + '/payments/' + payment.id, payload: empty,
    })
    expect(removed.statusCode).toBe(204)

    const cash: CashflowReport = (await api.inject(base + '/cashflow')).json()
    const after = await calendar(api)
    expect(cash.closingKopecks).toBe(before.balanceKopecks)
    expect(Object.values(after.reminders).flat()
      .some(item => item.counterparty.includes('Склад-Сити'))).toBe(false)
  } finally { await close() }
})

test('кривой платёж и чужой номер отклоняются, выход закрывает календарь', async () => {
  const { api, close } = await testServer()
  try {
    const wrong = [
      { counterparty: '', itemCode: 'rent', direction: 'out', dueOn: '2026-02-01', amountKopecks: 100 },
      { counterparty: 'ИП', itemCode: 'rent', direction: 'out', dueOn: '2026-02-01', amountKopecks: 0 },
      { counterparty: 'ИП', itemCode: 'rent', direction: 'out', dueOn: '01-02-2026', amountKopecks: 100 },
      { counterparty: 'ИП', itemCode: 'rent', direction: 'сюда', dueOn: '2026-02-01', amountKopecks: 100 },
    ]
    for (const payload of wrong) {
      const result = await api.inject({ method: 'POST', url: base + '/payments', payload })
      expect(result.statusCode, JSON.stringify(payload)).toBe(400)
    }
    // Статья должна существовать в справочнике.
    const unknown = await api.inject({
      method: 'POST', url: base + '/payments',
      payload: { counterparty: 'ИП', itemCode: 'ne_suschestvuet', direction: 'out', dueOn: '2026-02-01', amountKopecks: 100 },
    })
    expect(unknown.statusCode).toBe(400)

    expect((await api.inject({ method: 'PATCH', url: base + '/payments/9999', payload: { status: 'paid' } })).statusCode).toBe(404)
    expect((await api.inject({ method: 'DELETE', url: base + '/payments/9999', payload: empty })).statusCode).toBe(404)

    expect((await api.inject({ url: base + '/calendar', cookies: { demo: 'out' } })).statusCode).toBe(401)
    expect((await api.inject({
      method: 'POST', url: base + '/payments', cookies: { demo: 'out' },
      payload: { counterparty: 'ИП', itemCode: 'rent', direction: 'out', dueOn: '2026-02-01', amountKopecks: 100 },
    })).statusCode).toBe(401)
  } finally { await close() }
})

test('календарь не ломает отчёты: суммы прежние', async () => {
  const { api, close } = await testServer()
  try {
    const profit = (await api.inject(base + '/pnl?groupBy=month')).json()
    const net = profit.rows.find((item: { code: string }) => item.code === 'net_profit')
    expect(net.total).toBe(57825)
    const units = (await api.inject(base + '/unit-economics')).json()
    expect(units.totals.unitsSold).toBe(78)
  } finally { await close() }
})

test('перенос платежа закрывает кассовый разрыв', async () => {
  const { api, close } = await testServer()
  try {
    const before = await calendar(api)
    const gap = before.gap!
    const moved = await api.inject({
      method: 'PATCH', url: base + '/payments/' + gap.movePaymentId, payload: { dueOn: gap.moveToDay },
    })
    expect(moved.statusCode).toBe(200)
    expect(moved.json().dueOn).toBe(gap.moveToDay)

    // Совет календаря должен работать: после переноса минуса нет ни в один день.
    const after = await calendar(api)
    expect(after.gap).toBeNull()
    expect(after.days.every(entry => entry.balanceKopecks >= 0)).toBe(true)
  } finally { await close() }
})
