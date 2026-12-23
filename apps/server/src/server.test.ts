import { expect, test } from 'vitest'
import { createServer } from './server'

test('all six departments have a question and two tool ideas', async () => {
  const api = createServer(':memory:')
  try {
    const response = await api.inject('/api/session')
    expect(response.statusCode).toBe(200)
    const { departments } = response.json()
    expect(departments).toHaveLength(6)
    for (const dept of departments) {
      expect(dept.question).toMatch(/\?$/)
      expect(dept.ideas.length).toBeGreaterThanOrEqual(2)
    }
  } finally { await api.close() }
})

test('demo remembers the name, respects logout and restores access after login', async () => {
  const api = createServer(':memory:')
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
  } finally { await api.close() }
})
