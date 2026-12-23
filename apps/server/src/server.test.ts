import { expect, test } from 'vitest'
import { testServer } from './testing'

test('department navigation includes AI agents and returns only navigation data', async () => {
  const { api, close } = await testServer()
  try {
    const response = await api.inject('/api/session')
    expect(response.statusCode).toBe(200)
    const { departments } = response.json()
    expect(departments).toHaveLength(7)
    expect(departments).toContainEqual({ id: 'ai-agents', name: 'ИИ-агенты' })
    for (const dept of departments) {
      expect(dept).toEqual({ id: expect.any(String), name: expect.any(String) })
    }
  } finally { await close() }
})

test('demo remembers the name, respects logout and restores access after login', async () => {
  const { api, close } = await testServer()
  try {
    const edit = (name: string, cookies = {}) =>
      api.inject({ method: 'PATCH', url: '/api/profile', payload: { name }, cookies })
    expect((await edit('   ')).statusCode).toBe(400)
    expect((await edit('  Мария ')).json().name).toBe('Мария')
    const logout = await api.inject({ method: 'POST', url: '/api/logout', payload: {} })
    const cookies = { demo: logout.cookies[0]!.value }
    expect((await api.inject({ url: '/api/session', cookies })).json()).toBeNull()
    expect((await edit('Никита', cookies)).statusCode).toBe(401)
    const login = await api.inject({ method: 'POST', url: '/api/login', payload: {}, cookies })
    expect(login.json().name).toBe('Мария')
    expect(login.cookies[0]?.value).toBe('')
  } finally { await close() }
})

test('catalog separates stores and returns inclusive dates and integer kopecks', async () => {
  const { api, close } = await testServer()
  try {
    const base = '/api/v1/stores'
    expect((await api.inject(base)).json().map((s: { marketplace: string }) => s.marketplace))
      .toEqual(['wb', 'ozon'])
    expect((await api.inject(base + '/2/products')).json()).toEqual([
      { id: 3, storeId: 2, sku: 'CUP-01', name: 'Термокружка 450 мл' },
      { id: 4, storeId: 2, sku: 'BOX-03', name: 'Ланч-бокс' },
    ])
    const daily = base + '/1/daily'
    expect((await api.inject(daily)).json()).toHaveLength(14)
    expect((await api.inject(daily + '?from=2026-01-02&to=2026-01-02')).json()).toEqual([
      { productId: 1, day: '2026-01-02', unitsSold: 4, revenueKopecks: 480000, adSpendKopecks: 21000, stockUnits: 23 },
      { productId: 2, day: '2026-01-02', unitsSold: 0, revenueKopecks: 0, adSpendKopecks: 12000, stockUnits: 48 },
    ])
    expect((await api.inject(daily + '?from=2026-02-01')).json()).toEqual([])
    for (const query of ['?from=2026-02-30', '?to=oops', '?from=2026-01-03&to=2026-01-02']) {
      expect((await api.inject(daily + query)).statusCode).toBe(400)
    }
    expect((await api.inject(base + '/0/products')).statusCode).toBe(400)
    expect((await api.inject(base + '/99/daily')).statusCode).toBe(404)
    expect((await api.inject({ url: daily, cookies: { demo: 'out' } })).statusCode).toBe(401)
  } finally { await close() }
})
