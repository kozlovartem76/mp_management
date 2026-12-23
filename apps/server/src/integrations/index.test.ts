import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import { testServer } from '../testing'
import { localVault } from './vault'
import { verify } from './verify'

const root = '/api/v1/integrations/'
const headers = { host: '127.0.0.1:8790', origin: 'http://127.0.0.1:8790', 'x-mp-client': 'profile' }
const wb = 'example.test.wb'
const jg = 'sk-unit-test-only'

test('profile checks each service, encrypts on success, never returns keys and can disconnect', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mp-integrations-'))
  const send = vi.fn(async (url: string | URL | Request, _options?: RequestInit) =>
    Response.json(String(url).includes('wildberries') ? { Status: 'OK' } : { data: [{ id: 'test' }] }))
  const { api, db, close } = await testServer({ send, vault: localVault(dir) })
  const post = (service: string, key?: string) =>
    api.inject({ method: 'POST', url: root + service, headers, payload: { key } })
  const list = () => api.inject({ url: root, headers })
  try {
    expect((await list()).json()).toEqual([])
    for (const [service, key] of [['wb', jg], ['justgenit', wb], ['wb', '   '], ['foo', wb]] as const) {
      expect((await post(service, key)).statusCode).toBe(400)
    }
    expect(send).not.toHaveBeenCalled()
    const first = await post('wb', wb)
    expect(first.json()).toEqual({ provider: 'wb', issue: null, checkedAt: expect.any(String) })
    expect((await post('justgenit', jg)).statusCode).toBe(200)
    expect(send).toHaveBeenNthCalledWith(1, 'https://common-api.wildberries.ru/ping',
      expect.objectContaining({ method: 'GET', redirect: 'error', headers: expect.objectContaining({ Authorization: wb }) }))
    expect(send).toHaveBeenNthCalledWith(2, 'https://justgenit.com/v1/models',
      expect.objectContaining({ method: 'GET', redirect: 'error', headers: expect.objectContaining({ Authorization: 'Bearer ' + jg }) }))
    const listed = await list()
    expect(listed.json()).toHaveLength(2)
    expect(listed.headers['cache-control']).toBe('no-store')
    expect(listed.body).not.toContain(wb)
    expect(listed.body).not.toContain(jg)
    const sealed = (await db.query("SELECT encrypted_key FROM profile_integrations WHERE provider='wb'")).rows[0].encrypted_key
    expect(sealed.includes(wb)).toBe(false)
    expect(await localVault(dir).open('wb', sealed)).toBe(wb)
    await expect(localVault(dir).open('justgenit', sealed)).rejects.toThrow()

    send.mockResolvedValueOnce(Response.json({ detail: jg }, { status: 401 }))
    const invalid = await post('wb', 'bad.other.token')
    expect(invalid.statusCode).toBe(422)
    expect(invalid.body).not.toContain(jg)
    expect((await post('wb/check')).json().issue).toBeNull()
    expect(send.mock.calls.at(-1)?.[1]?.headers).toMatchObject({ Authorization: wb })
    send.mockRejectedValueOnce(new Error(wb))
    const failed = await post('wb/check')
    expect(failed.json().issue).toBeTruthy()
    expect(failed.body).not.toContain(wb)
    expect((await post('wb', 'replacement.unit.test')).json().issue).toBeNull()
    await post('wb/check')
    expect(send.mock.calls.at(-1)?.[1]?.headers).toMatchObject({ Authorization: 'replacement.unit.test' })
    expect((await api.inject({ method: 'DELETE', url: root + 'wb', headers, payload: {} })).statusCode).toBe(204)
    expect((await post('wb/check')).statusCode).toBe(404)
    expect((await list()).json().map((row: {provider: string}) => row.provider)).toEqual(['justgenit'])
  } finally { await close(); await rm(dir, { recursive: true, force: true }) }
})

test('integration routes reject logout, invalid origins, cross-site forms and malformed input', async () => {
  const send = vi.fn<typeof fetch>()
  const { api, close } = await testServer({ send })
  try {
    expect((await api.inject({ url: root, headers, cookies: { demo: 'out' } })).statusCode).toBe(401)
    for (const bad of [{ ...headers, origin: 'https://example.com' }, { ...headers, host: 'example.com' }, {}]) {
      const result = await api.inject({ url: root + 'wb', method: 'POST', headers: bad, payload: { key: wb } })
      expect(result.statusCode).toBe(403)
    }
    const result = await api.inject({ url: root + 'wb', method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' }, payload: '{"key":"' + wb })
    expect(result.statusCode).toBe(400)
    expect(result.body).not.toContain(wb)
    expect(send).not.toHaveBeenCalled()
  } finally { await close() }
})

test('rejects misleading successes, upstream throttling and empty catalogs', async () => {
  for (const data of [{}, { error: 'invalid' }, { data: [] }]) {
    expect(await verify('justgenit', jg, async () => Response.json(data))).toBeTruthy()
  }
  expect(await verify('wb', wb, async () => Response.json({ Status: 'Fail' }))).toBeTruthy()
  expect(await verify('wb', wb, async () => new Response(null, { status: 429 }))).toMatch(/минуту/)
})
