import { expect, test } from 'vitest'
import { testServer } from '../../testing'

test('__ID__ returns total units and respects logout', async () => {
  const { api, close } = await testServer()
  try {
    const url = '/api/v1/modules/__ID__/summary'
    const result = await api.inject(url)
    expect(result.statusCode).toBe(200)
    expect(result.json()).toEqual({ units: 78 })
    expect((await api.inject({ url, cookies: { demo: 'out' } })).statusCode).toBe(401)
  } finally { await close() }
})
