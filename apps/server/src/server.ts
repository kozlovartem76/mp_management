import { migrate, openDatabase } from './db'
import { loadModules } from './modules'
import { registerIntegrations, type IntegrationOptions } from './integrations'
import { registerCatalog } from './catalog'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import serveStatic from '@fastify/static'
import { departmentNames, type DepartmentId, type Workspace } from '@mp/core'

const root = fileURLToPath(new URL('../../../', import.meta.url))

export function createServer(db = openDatabase(), integrations: IntegrationOptions = {}) {
  const app = Fastify({ bodyLimit: 4096 })
  app.addHook('onClose', async () => db.end())
  const departments = (Object.keys(departmentNames) as DepartmentId[]).map(id => ({
    id, name: departmentNames[id],
  }))
  app.register(cookie)
  // Demo only. A first visit opens the demo, and signing out persists per browser.
  app.register(async api => {
    const modules = await loadModules()
    await migrate(db, modules)
    async function workspace(): Promise<Workspace> {
      const { rows } = await db.query('SELECT name FROM demo_profile WHERE id = 1')
      return { name: rows[0].name, departments,
        modules: modules.map(({ id, title, department }) => ({ id, title, department })) }
    }

    api.addHook('onRequest', async (request, reply) => {
      reply.header('Cache-Control', 'no-store')
      if (request.method !== 'GET' && request.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') {
        return reply.code(415).send({ message: 'Нужен JSON' })
      }
    })
    api.get('/session', async request =>
      request.cookies.demo === 'out' ? null : workspace())
    api.post('/login', async (_request, reply) => {
      reply.clearCookie('demo', { path: '/' })
      return workspace()
    })
    api.post('/logout', async (_request, reply) => {
      reply.setCookie('demo', 'out', { path: '/', httpOnly: true, sameSite: 'strict', maxAge: 86400 * 30 })
      return reply.send(null)
    })
    api.patch<{ Body: { name: string } }>('/profile', {
      schema: { body: { type: 'object', required: ['name'], properties: {
        name: { type: 'string', minLength: 1, maxLength: 40, pattern: '\\S' },
      } } },
    }, async (request, reply) => {
      if (request.cookies.demo === 'out') return reply.code(401).send({ message: 'Войдите в демо' })
      await db.query('UPDATE demo_profile SET name = $1 WHERE id = 1', [request.body.name.trim()])
      return workspace()
    })
    api.register(async v1 => {
      v1.addHook('onRequest', async (request, reply) => {
        if (request.cookies.demo === 'out') return reply.code(401).send({ message: 'Войдите в демо' })
      })
      v1.register(async scope => registerIntegrations(scope, db, integrations), { prefix: '/integrations' })
      registerCatalog(v1, db)
      for (const mod of modules) {
        v1.register(async scope => mod.register(scope, db), { prefix: '/modules/' + mod.id })
      }
    }, { prefix: '/v1' })
  }, { prefix: '/api' })

  const dist = join(root, 'apps/web/dist')
  if (existsSync(join(dist, 'index.html'))) app.register(serveStatic, { root: dist })
  return app
}
