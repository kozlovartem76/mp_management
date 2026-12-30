// Проверка значимости для двух долей. Своя реализация на две формулы вместо
// пакета: зависимость ради двух функций пришлось бы обновлять и проверять,
// а эти двадцать строк закрываются тестом на известных числах.

// Приближение функции ошибок, Абрамовиц — Стиган 7.1.26. Погрешность < 1,5e-7 —
// на четырёх значащих цифрах p-значения это не видно.
function erf(x: number) {
  const sign = x < 0 ? -1 : 1
  const t = 1 / (1 + 0.3275911 * Math.abs(x))
  const series = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t
    - 0.284496736) * t + 0.254829592) * t
  return sign * (1 - series * Math.exp(-x * x))
}

export function normalCdf(z: number) {
  return 0.5 * (1 + erf(z / Math.SQRT2))
}

export type Proportion = { successes: number; total: number }

export type ProportionTest = {
  /** Доли до и после, от 0 до 1. null, когда в окне нет наблюдений. */
  before: number | null
  after: number | null
  /** Разница в процентных пунктах: after − before. */
  diff: number | null
  /** Относительное изменение: на сколько процентов стало больше или меньше. */
  relative: number | null
  /** Границы 95 % доверительного интервала для разницы. */
  low: number | null
  high: number | null
  z: number | null
  p: number | null
  significant: boolean
}

const EMPTY: ProportionTest = {
  before: null, after: null, diff: null, relative: null,
  low: null, high: null, z: null, p: null, significant: false,
}

const Z_95 = 1.959964
const Z_POWER_80 = 0.8416212

/**
 * Двухсторонний z-тест для двух долей. Значимой считаем разницу при p < 0,05.
 * Для самого теста берём объединённую оценку доли (так проверяется гипотеза
 * о равенстве), а для доверительного интервала — раздельную: интервал описывает
 * саму разницу, и объединённая оценка сузила бы его неправдиво.
 */
export function proportionTest(before: Proportion, after: Proportion): ProportionTest {
  if (!Number.isFinite(before.total) || !Number.isFinite(after.total)) return EMPTY
  if (before.total <= 0 || after.total <= 0) return EMPTY

  const a = before.successes / before.total
  const b = after.successes / after.total
  const diff = b - a
  const relative = a > 0 ? diff / a : null

  const pooled = (before.successes + after.successes) / (before.total + after.total)
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / before.total + 1 / after.total))
  // se = 0, когда обе доли равны нулю или единице: разницы нет и делить нечего.
  // p задаём единицей явно — приближение erf в нуле даёт 1 − 1e-9, и равенство
  // долей выглядело бы как едва заметное различие.
  const z = se > 0 ? diff / se : 0
  const p = se > 0 ? 2 * (1 - normalCdf(Math.abs(z))) : 1

  const seDiff = Math.sqrt(a * (1 - a) / before.total + b * (1 - b) / after.total)
  return {
    before: a, after: b, diff, relative,
    low: diff - Z_95 * seDiff, high: diff + Z_95 * seDiff,
    z, p, significant: p < 0.05,
  }
}

/**
 * Сколько наблюдений нужно в каждом окне, чтобы заметить изменение доли
 * на `effect` (0.1 — десять процентов относительно базовой доли).
 * Двухсторонний уровень 0,05 и мощность 80 % — договорённость по умолчанию:
 * при меньшей мощности инструмент будет часто говорить «разницы нет» там, где она есть.
 */
export function requiredSample(baseRate: number, effect = 0.1): number | null {
  if (!(baseRate > 0) || baseRate >= 1 || !(effect > 0)) return null
  const target = baseRate * (1 + effect)
  if (target >= 1) return null
  const mean = (baseRate + target) / 2
  const numerator = Z_95 * Math.sqrt(2 * mean * (1 - mean))
    + Z_POWER_80 * Math.sqrt(baseRate * (1 - baseRate) + target * (1 - target))
  return Math.ceil(numerator ** 2 / (target - baseRate) ** 2)
}
