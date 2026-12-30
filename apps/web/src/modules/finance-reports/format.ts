import type { ReportPeriod } from '@mp/core'

// Отчёты обязаны сходиться до копейки, поэтому копейки не прячем.
const currency = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' })
export const money = (kopecks: number) => currency.format(kopecks / 100)

export const signed = (kopecks: number, kind: 'income' | 'expense' | 'subtotal' | 'in' | 'out') => {
  if (!kopecks) return '—'
  return kind === 'expense' || kind === 'out' ? '−' + money(kopecks) : money(kopecks)
}

export const percent = (part: number, whole: number) =>
  whole ? (part / whole * 100).toFixed(1).replace('.', ',') + '%' : '—'

const short = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'UTC' })
const long = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const monthOnly = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: '2-digit', timeZone: 'UTC' })
const parse = (day: string) => new Date(day + 'T00:00:00Z')

export const dayLabel = (day: string) => long.format(parse(day))

export function periodTitle(period: string, groupBy: ReportPeriod) {
  if (groupBy === 'month') return monthOnly.format(parse(period))
  return (groupBy === 'week' ? 'с ' : '') + short.format(parse(period))
}

/** «через 3 дня», «сегодня», «просрочен на 2 дня» — срок словами, а не числом. */
export function dueLabel(daysLeft: number) {
  if (daysLeft === 0) return 'сегодня'
  const days = Math.abs(daysLeft)
  const tail = days % 100 >= 11 && days % 100 <= 14 ? 'дней'
    : days % 10 === 1 ? 'день' : days % 10 >= 2 && days % 10 <= 4 ? 'дня' : 'дней'
  return daysLeft < 0 ? `просрочен на ${days} ${tail}` : `через ${days} ${tail}`
}
