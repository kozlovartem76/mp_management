import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { providers, type Provider } from '@mp/core'
import { localVault } from './vault'
import { accepts, verify } from './verify'

export type IntegrationOptions = { vault?: ReturnType<typeof localVault>; send?: typeof fetch }
type Service = { Params: { provider: Provider } }
const params = { type: 'object', required: ['provider'], properties: {
  provider: { type: 'string', enum: providers },
} }
const status = 'provider, checked_at AS "checkedAt", issue'

export function registerIntegrations(api: FastifyInstance, db: Pool, options: IntegrationOptions) {
  const vault = options.vault ?? localVault()
  api.addHook('onRequest', async (request, reply) => {
    const { host, origin } = request.headers
    if (!host || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
        (origin && origin !== 'http://' + host) || request.headers['x-mp-client'] !== 'profile') {
      return reply.code(403).send({ message: 'Откройте профиль на этом компьютере.' })
    }
  })
  api.setErrorHandler((error, _request, reply) => {
    // Do not echo even malformed request bodies containing a pasted credential.
    const code = (error as { statusCode?: number }).statusCode
    if (code && code >= 400 && code < 500) {
      return reply.code(code).send({ message: 'Проверьте сервис и формат ключа.' })
    }
    return reply.code(500).send({ message: 'Проверьте доступ к локальному хранилищу и базе данных.' })
  })
  api.get('/', async () =>
    (await db.query('SELECT ' + status + ' FROM profile_integrations WHERE profile_id = 1')).rows)

  api.post<Service & { Body: { key: string } }>('/:provider', {
    schema: { params, body: { type: 'object', required: ['key'],
      properties: { key: { type: 'string', minLength: 1, maxLength: 3500 } } } },
  }, async (request, reply) => {
    const { provider } = request.params
    const key = request.body.key.trim().replace(/^Bearer\s+/i, '')
    if (!accepts(provider, key)) {
      const message = provider === 'wb' ? 'Вставьте персональный токен WB целиком.' : 'Вставьте ключ JustGenIt, который начинается с sk-.'
      return reply.code(400).send({ message })
    }
    const issue = await verify(provider, key, options.send)
    if (issue) return reply.code(422).send({ message: issue })
    const sealed = await vault.seal(provider, key)
    const result = await db.query(`INSERT INTO profile_integrations (profile_id, provider, encrypted_key)
      VALUES (1, $1, $2) ON CONFLICT (profile_id, provider) DO UPDATE SET
      encrypted_key = EXCLUDED.encrypted_key, checked_at = now(), issue = NULL RETURNING ${status}`,
    [provider, sealed])
    return result.rows[0]
  })

  api.post<Service>('/:provider/check', { schema: { params } }, async (request, reply) => {
    const { provider } = request.params
    const result = await db.query('SELECT encrypted_key FROM profile_integrations WHERE profile_id = 1 AND provider = $1', [provider])
    if (!result.rowCount) return reply.code(404).send({ message: 'Подключение не найдено. Обновите страницу.' })
    const sealed = result.rows[0].encrypted_key
    let issue: string | null
    try {
      const key = await vault.open(provider, sealed)
      issue = await verify(provider, key, options.send)
    } catch {
      issue = 'Ключ недоступен на этом компьютере. Подключите его заново.'
    }
    // A check in flight must not overwrite a replacement or recreate a deleted key.
    const saved = await db.query(`UPDATE profile_integrations SET checked_at = now(), issue = $2
      WHERE profile_id = 1 AND provider = $1 AND encrypted_key = $3 RETURNING ${status}`, [provider, issue, sealed])
    if (!saved.rowCount) return reply.code(409).send({ message: 'Подключение изменилось. Обновите страницу.' })
    return saved.rows[0]
  })
  api.delete<Service>('/:provider', { schema: { params } }, async (request, reply) => {
    await db.query('DELETE FROM profile_integrations WHERE profile_id = 1 AND provider = $1', [request.params.provider])
    return reply.code(204).send()
  })
}
