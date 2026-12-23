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

export const providers = ['wb', 'justgenit'] as const
export type Provider = (typeof providers)[number]
export type IntegrationStatus = {
  provider: Provider
  checkedAt: string
  issue: string | null
}
