export const departmentNames = {
  sales: 'Продажи',
  design: 'Дизайн',
  procurement: 'Закупки',
  finance: 'Финансы',
  accounting: 'Бухгалтерия',
  'market-analytics': 'Аналитика рынка',
} as const

export type DepartmentId = keyof typeof departmentNames

export type Department = {
  id: DepartmentId
  name: string
  question: string
  ideas: { name: string; description: string }[]
}

export type Workspace = {
  name: string
  departments: Department[]
}
