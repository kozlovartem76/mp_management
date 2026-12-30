import { expect, test } from 'vitest'
import { normalCdf, proportionTest, requiredSample } from './stats'

test('normalCdf совпадает с табличными значениями', () => {
  expect(normalCdf(0)).toBeCloseTo(0.5, 6)
  expect(normalCdf(1.959964)).toBeCloseTo(0.975, 5)
  expect(normalCdf(-1.959964)).toBeCloseTo(0.025, 5)
  expect(normalCdf(2.575829)).toBeCloseTo(0.995, 5)
})

test('крупная разница долей признаётся значимой', () => {
  const result = proportionTest({ successes: 400, total: 10000 }, { successes: 520, total: 10000 })
  expect(result.before).toBeCloseTo(0.04, 6)
  expect(result.after).toBeCloseTo(0.052, 6)
  expect(result.diff).toBeCloseTo(0.012, 6)
  expect(result.relative).toBeCloseTo(0.3, 6)
  expect(result.z).toBeCloseTo(4.05, 2)
  expect(result.p).toBeLessThan(0.001)
  expect(result.significant).toBe(true)
})

test('мелкая разница на малой выборке остаётся шумом', () => {
  const result = proportionTest({ successes: 29, total: 1000 }, { successes: 34, total: 1000 })
  expect(result.z).toBeCloseTo(0.64, 2)
  expect(result.p).toBeGreaterThan(0.4)
  expect(result.significant).toBe(false)
  // Интервал накрывает ноль — направление изменения неизвестно.
  expect(result.low).toBeLessThan(0)
  expect(result.high).toBeGreaterThan(0)
})

test('перестановка окон меняет знак, но не значимость', () => {
  const up = proportionTest({ successes: 171, total: 4500 }, { successes: 234, total: 4500 })
  const down = proportionTest({ successes: 234, total: 4500 }, { successes: 171, total: 4500 })
  expect(up.significant).toBe(true)
  expect(down.significant).toBe(true)
  expect(up.p).toBeCloseTo(down.p!, 10)
  expect(up.diff).toBeCloseTo(-down.diff!, 10)
})

test('пустые окна не ломают расчёт', () => {
  const empty = proportionTest({ successes: 0, total: 0 }, { successes: 10, total: 100 })
  expect(empty.before).toBeNull()
  expect(empty.p).toBeNull()
  expect(empty.significant).toBe(false)
  // Ноль успехов в обоих окнах — разницы нет, а не деление на ноль.
  const zeros = proportionTest({ successes: 0, total: 500 }, { successes: 0, total: 500 })
  expect(zeros.z).toBe(0)
  expect(zeros.p).toBe(1)
  expect(zeros.relative).toBeNull()
  expect(zeros.significant).toBe(false)
})

test('размер выборки растёт при редком событии и мелком эффекте', () => {
  const rare = requiredSample(0.04, 0.1)
  const frequent = requiredSample(0.2, 0.1)
  expect(rare).toBeGreaterThan(frequent!)
  // Вдвое меньший эффект требует примерно вчетверо больше наблюдений.
  expect(requiredSample(0.04, 0.05)! / rare!).toBeCloseTo(4, 0)
  expect(requiredSample(0, 0.1)).toBeNull()
  expect(requiredSample(0.04, 0)).toBeNull()
})
