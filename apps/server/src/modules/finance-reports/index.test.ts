import { expect, test } from 'vitest'
import type { CashflowReport, PnlReport, UnitEconomicsReport } from '@mp/core'
import { testServer } from '../../testing'

const base = '/api/v1/modules/finance-reports'
const row = <T extends { code: string }>(report: { rows: T[] }, code: string) =>
  report.rows.find(item => item.code === code)

test('ОПиУ сходится по всем промежуточным итогам на учебных данных', async () => {
  const { api, close } = await testServer()
  try {
    const result = await api.inject(base + '/pnl?groupBy=month')
    expect(result.statusCode).toBe(200)
    const report: PnlReport = result.json()
    expect(report.periods).toEqual(['2026-01-01'])

    const total = (code: string) => row(report, code)!.total
    expect(total('revenue')).toBe(7935000)
    expect(total('returns')).toBe(80000)
    expect(total('net_revenue')).toBe(7855000)
    expect(total('cogs')).toBe(3033000)
    expect(total('gross_profit')).toBe(4822000)
    expect(total('group_mp')).toBe(2488300)
    expect(total('margin_profit')).toBe(1770675)
    expect(total('group_fixed')).toBe(840000)
    expect(total('operating_profit')).toBe(930675)
    expect(total('group_tax')).toBe(872850)
    expect(total('net_profit')).toBe(57825)

    // Каждый промежуточный итог выводится из предыдущего, а не считается отдельно.
    expect(total('net_revenue')).toBe(total('revenue') - total('returns'))
    expect(total('gross_profit')).toBe(total('net_revenue') - total('cogs'))
    expect(total('margin_profit'))
      .toBe(total('gross_profit') - total('group_mp') - total('acquiring') - total('ads'))
    expect(total('operating_profit')).toBe(total('margin_profit') - total('group_fixed'))
    expect(total('net_profit')).toBe(total('operating_profit') - total('group_tax'))
    expect(report.rates).toEqual({
      usnPercent: 6, vatPercent: 5, acquiringPercent: 1.5, payoutLagDays: 14,
    })
  } finally { await close() }
})

test('удержания маркетплейса показаны построчно, а не одной суммой', async () => {
  const { api, close } = await testServer()
  try {
    const report: PnlReport = (await api.inject(base + '/pnl?groupBy=month')).json()
    const held = ['mp_commission', 'mp_logistics', 'mp_storage', 'mp_acceptance',
      'mp_penalties', 'mp_other']
    for (const code of held) {
      const line = row(report, code)
      expect(line, code).toBeDefined()
      expect(line!.level, code).toBe(1)
      expect(line!.total, code).toBeGreaterThan(0)
    }
    // Сумма детализации равна строке блока — иначе в отчёте потерялась статья.
    expect(held.reduce((sum, code) => sum + row(report, code)!.total, 0))
      .toBe(row(report, 'group_mp')!.total)

    // Реклама не внутри удержаний, а своей строкой верхнего уровня.
    expect(row(report, 'ads')!.level).toBe(0)
    expect(held).not.toContain('ads')
    // Эквайринг и оба налога тоже отдельными строками.
    expect(row(report, 'acquiring')!.total).toBe(119025)
    expect(row(report, 'tax_usn')!.total).toBe(476100)
    expect(row(report, 'tax_vat')!.total).toBe(396750)
  } finally { await close() }
})

test('в ДДС остаток на конец равен остатку на начало плюс приход минус расход', async () => {
  const { api, close } = await testServer()
  try {
    const report: CashflowReport = (await api.inject(base + '/cashflow')).json()
    const income = row(report, 'total_in')!.total
    const outcome = row(report, 'total_out')!.total
    expect(report.openingKopecks).toBe(15000000)
    expect(row(report, 'net_flow')!.total).toBe(income - outcome)
    expect(report.closingKopecks).toBe(report.openingKopecks! + income - outcome)
    expect(report.closingKopecks).toBe(14947675)
    // Деньги и прибыль расходятся: это главный смысл двух отчётов.
    const profit: PnlReport = (await api.inject(base + '/pnl?groupBy=month')).json()
    expect(row(profit, 'net_profit')!.total).not.toBe(row(report, 'net_flow')!.total)
  } finally { await close() }
})

test('нетто-поступление маркетплейса равно выручке за вычетом удержаний', async () => {
  const { api, close } = await testServer()
  try {
    const profit: PnlReport = (await api.inject(base + '/pnl?groupBy=month')).json()
    const cash: CashflowReport = (await api.inject(base + '/cashflow')).json()
    const held = row(profit, 'group_mp')!.total
      + row(profit, 'acquiring')!.total
      + row(profit, 'returns')!.total
    // Маркетплейс платит нетто. Если бы удержания попали ещё и в расходы ДДС,
    // равенство сломалось бы — это защита от двойного счёта.
    expect(row(cash, 'mp_payout')!.total).toBe(row(profit, 'revenue')!.total - held)
  } finally { await close() }
})

test('юнит-экономика находит убыточный артикул', async () => {
  const { api, close } = await testServer()
  try {
    const report: UnitEconomicsReport = (await api.inject(base + '/unit-economics')).json()
    expect(report.rows).toHaveLength(4)
    // Учебные продажи не изменились: те же 78 штук, что и в шаблоне модуля.
    expect(report.totals.unitsSold).toBe(78)
    expect(report.totals.revenueKopecks).toBe(7935000)

    const bag = report.rows.find(item => item.sku === 'BAG-02')!
    expect(bag.marginKopecks).toBe(-43800)
    expect(bag.marginKopecks).toBe(bag.revenueKopecks - bag.returnsKopecks - bag.cogsKopecks
      - bag.commissionKopecks - bag.logisticsKopecks - bag.acquiringKopecks - bag.adsKopecks)
    expect(report.rows.filter(item => item.marginKopecks > 0)).toHaveLength(3)

    // Нераспределяемые расходы названы явно, а не спрятаны в прочее.
    expect(report.warnings.join(' ')).toContain('Хранение')
  } finally { await close() }
})

test('фильтр по магазину уменьшает выручку и предупреждает об общих расходах', async () => {
  const { api, close } = await testServer()
  try {
    const all: PnlReport = (await api.inject(base + '/pnl?groupBy=month')).json()
    const north: PnlReport = (await api.inject(base + '/pnl?groupBy=month&storeId=1')).json()
    const south: PnlReport = (await api.inject(base + '/pnl?groupBy=month&storeId=2')).json()
    expect(north.rows.find(item => item.code === 'revenue')!.total).toBe(4320000)
    expect(row(north, 'revenue')!.total + row(south, 'revenue')!.total)
      .toBe(row(all, 'revenue')!.total)
    // Аренда и зарплаты общефирменные: в отчёт по одному магазину они не входят.
    expect(row(north, 'group_fixed')!.total).toBe(0)
    expect(north.warnings.join(' ')).toContain('Общефирменные расходы')

    const cash: CashflowReport = (await api.inject(base + '/cashflow?storeId=1')).json()
    expect(cash.openingKopecks).toBeNull()
    expect(cash.warnings.join(' ')).toContain('Остаток на счетах')
  } finally { await close() }
})

test('группировка по дням даёт колонку на каждый день периода', async () => {
  const { api, close } = await testServer()
  try {
    const report: PnlReport = (await api.inject(base + '/pnl?from=2026-01-01&to=2026-01-07')).json()
    expect(report.periods).toHaveLength(7)
    expect(report.periods[0]).toBe('2026-01-01')
    // Сумма по колонкам равна итогу строки.
    const revenue = row(report, 'revenue')!
    expect(report.periods.reduce((sum, period) => sum + (revenue.byPeriod[period] ?? 0), 0))
      .toBe(revenue.total)

    const range = (await api.inject(base + '/range')).json()
    expect(range.from).toBe('2026-01-01')
    expect(range.to).toBe('2026-01-28')
  } finally { await close() }
})

test('пустая себестоимость попадает в предупреждения, а не молчит', async () => {
  const { api, db, close } = await testServer()
  try {
    await db.query('DELETE FROM finance_reports_product_costs WHERE product_id = 1')
    const report: PnlReport = (await api.inject(base + '/pnl?groupBy=month')).json()
    expect(report.warnings.join(' ')).toContain('Себестоимость не заполнена')
    expect(row(report, 'cogs')!.total).toBe(3033000 - 1260000)

    const units: UnitEconomicsReport = (await api.inject(base + '/unit-economics')).json()
    expect(units.warnings.join(' ')).toContain('CUP-01')
  } finally { await close() }
})

test('неверный период и чужой магазин отклоняются, выход закрывает отчёты', async () => {
  const { api, close } = await testServer()
  try {
    const wrong = await api.inject(base + '/pnl?from=2026-01-07&to=2026-01-01')
    expect(wrong.statusCode).toBe(400)
    expect(wrong.json().message).toContain('период')

    expect((await api.inject(base + '/cashflow?storeId=404')).statusCode).toBe(404)
    expect((await api.inject(base + '/pnl?from=07-01-2026')).statusCode).toBe(400)

    for (const path of ['/pnl', '/cashflow', '/unit-economics', '/range']) {
      const closed = await api.inject({ url: base + path, cookies: { demo: 'out' } })
      expect(closed.statusCode, path).toBe(401)
    }
  } finally { await close() }
})

test('период без данных отдаёт пустой отчёт, а не ошибку', async () => {
  const { api, close } = await testServer()
  try {
    const query = '?from=2027-03-01&to=2027-03-31'
    const profit: PnlReport = (await api.inject(base + '/pnl' + query)).json()
    expect(profit.periods).toEqual([])
    expect(row(profit, 'net_profit')!.total).toBe(0)

    const cash: CashflowReport = (await api.inject(base + '/cashflow' + query)).json()
    expect(row(cash, 'net_flow')!.total).toBe(0)
    expect(cash.warnings.join(' ')).toContain('движений денег нет')

    const units: UnitEconomicsReport = (await api.inject(base + '/unit-economics' + query)).json()
    expect(units.rows).toEqual([])
    expect(units.totals.unitsSold).toBe(0)
  } finally { await close() }
})
