export const departmentNames = {
  sales: 'Продажи',
  design: 'Дизайн',
  procurement: 'Закупки',
  finance: 'Финансы',
  accounting: 'Бухгалтерия',
  'market-analytics': 'Аналитика рынка',
  'ai-agents': 'ИИ-агенты',
} as const

export type DepartmentId = keyof typeof departmentNames

export type Department = {
  id: DepartmentId
  name: string
}

export type Workspace = {
  name: string
  departments: Department[]
  modules: ModuleInfo[]
}

export type ModuleInfo = { id: string; department: DepartmentId; title: string }
export type Store = { id: number; marketplace: 'wb' | 'ozon'; name: string }
export type Product = { id: number; storeId: number; sku: string; name: string }
export type DailyMetric = {
  productId: number
  day: string
  unitsSold: number
  revenueKopecks: number
  adSpendKopecks: number
  stockUnits: number
}

// Финансовые отчёты. Все суммы — целые копейки: рубли с копейками в double
// накапливают ошибку округления, а целая копейка укладывается в безопасное целое JS.
export const reportPeriods = ['day', 'week', 'month'] as const
export type ReportPeriod = (typeof reportPeriods)[number]

// level 1 — строка внутри блока (удержание маркетплейса, постоянный расход, налог).
// kind 'subtotal' — промежуточный итог, его не складывают с остальными строками.
export type ReportRow = {
  code: string
  name: string
  kind: 'income' | 'expense' | 'subtotal'
  level: 0 | 1
  byPeriod: Record<string, number>
  total: number
}

export type ReportRates = {
  usnPercent: number
  vatPercent: number
  acquiringPercent: number
  payoutLagDays: number
}

export type PnlReport = {
  periods: string[]
  rows: ReportRow[]
  rates: ReportRates | null
  warnings: string[]
}

export type CashflowRow = {
  code: string
  name: string
  kind: 'in' | 'out' | 'subtotal'
  activity: 'operating' | 'investing' | 'financing' | null
  level: 0 | 1
  total: number
}

export type CashflowReport = {
  // null, когда выбран один магазин: остаток на счетах по магазинам не распределяется.
  openingKopecks: number | null
  closingKopecks: number | null
  rows: CashflowRow[]
  warnings: string[]
}

export type UnitEconomicsTotals = {
  unitsSold: number
  revenueKopecks: number
  returnsKopecks: number
  cogsKopecks: number
  commissionKopecks: number
  logisticsKopecks: number
  acquiringKopecks: number
  adsKopecks: number
  marginKopecks: number
}

export type UnitEconomicsRow = UnitEconomicsTotals & {
  productId: number
  storeId: number
  storeName: string
  sku: string
  productName: string
}

export type UnitEconomicsReport = {
  rows: UnitEconomicsRow[]
  totals: UnitEconomicsTotals
  warnings: string[]
}

export type ReportRange = { from: string; to: string } | null

/** Статья финансового отчёта из справочника модуля. */
export type ReportItem = { code: string; name: string; kind: 'income' | 'expense' }

// Платёжный календарь. Плановый платёж — намерение, движение денег — факт.
export const paymentStatuses = ['planned', 'paid', 'cancelled'] as const
export type PaymentStatus = (typeof paymentStatuses)[number]

export type PlannedPayment = {
  id: number
  counterparty: string
  itemCode: string
  itemName: string
  direction: 'in' | 'out'
  dueOn: string
  amountKopecks: number
  status: PaymentStatus
  paidOn: string | null
  note: string | null
  /** Дней до срока относительно «сегодня»; отрицательное значение — просрочено. */
  daysLeft: number
}

export type CalendarDay = {
  day: string
  inKopecks: number
  outKopecks: number
  /** Остаток на конец дня нарастающим итогом. */
  balanceKopecks: number
  gap: boolean
  low: boolean
  payments: PlannedPayment[]
}

export type CashGap = {
  /** Первый день, когда остаток отрицательный. */
  day: string
  /** Самая глубокая нехватка за весь прогноз, а не минус первого дня. */
  shortfallKopecks: number
  deepestDay: string
  payments: PlannedPayment[]
  advice: string
  movePaymentId: number | null
  moveToDay: string | null
}

export type PaymentCalendar = {
  asOf: string
  balanceKopecks: number
  safetyKopecks: number
  days: CalendarDay[]
  reminders: {
    overdue: PlannedPayment[]
    today: PlannedPayment[]
    week: PlannedPayment[]
    later: PlannedPayment[]
  }
  gap: CashGap | null
  nextPayment: PlannedPayment | null
  /** Недавно оплаченные планы: по ним видно, во что превратилась отметка «Оплачено». */
  paid: PlannedPayment[]
  warnings: string[]
}

// Проверка изменений карточки. Площадки не делят трафик между версиями одного
// артикула, поэтому сравниваются два периода подряд, а не две группы покупателей.
export const cardChanges = [
  'main_photo', 'infographic', 'photo_set', 'video', 'title', 'description', 'attributes',
] as const
export type CardChange = (typeof cardChanges)[number]

export type CardVersion = {
  id: number
  productId: number
  versionNo: number
  publishedOn: string
  hypothesis: string
  author: string
  changes: CardChange[]
}

export type FunnelWindow = {
  from: string
  to: string
  days: number
  impressions: number
  cardOpens: number
  cartAdds: number
  unitsSold: number
  revenueKopecks: number
  adSpendKopecks: number
  // null, когда за окно нет ни одной строки продаж или продаж было ноль.
  minStockUnits: number | null
  priceKopecks: number | null
}

// Доли и разница приходят в долях единицы: 0.052 — это 5,2 %.
export type MetricComparison = {
  key: 'ctr' | 'cart' | 'order'
  name: string
  /** За какой элемент карточки отвечает этот шаг воронки. */
  hint: string
  before: number | null
  after: number | null
  diff: number | null
  relative: number | null
  low: number | null
  high: number | null
  p: number | null
  significant: boolean
}

export type Guardrail = {
  code: 'stock_out' | 'ad_spike' | 'price_change' | 'low_traffic' | 'short_window' | 'uneven_windows'
  text: string
}

export type TestVerdict = 'blocked' | 'keep' | 'rollback' | 'mixed' | 'inconclusive'

export type CardTestResult = {
  id: number
  version: CardVersion
  storeName: string
  sku: string
  productName: string
  before: FunnelWindow
  after: FunnelWindow
  metrics: MetricComparison[]
  /** Выручка на 1000 показов в копейках — денежный итог сравнения. */
  revenuePerMilleBefore: number | null
  revenuePerMilleAfter: number | null
  guardrails: Guardrail[]
  verdict: TestVerdict
  summary: string
  nextStep: string
}

export type CardSummary = {
  productId: number
  storeId: number
  storeName: string
  sku: string
  productName: string
  impressions: number
  cardOpens: number
  ctr: number | null
  versions: number
  testId: number | null
}

export const providers = ['wb', 'justgenit'] as const
export type Provider = (typeof providers)[number]
export type IntegrationStatus = {
  provider: Provider
  checkedAt: string
  issue: string | null
}
