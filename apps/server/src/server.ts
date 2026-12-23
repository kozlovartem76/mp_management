import { DatabaseSync } from 'node:sqlite'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import serveStatic from '@fastify/static'
import { departmentNames, type Department, type DepartmentId, type Workspace } from '@mp/core'

const root = fileURLToPath(new URL('../../../', import.meta.url))

// Department content lives in the same Markdown files students edit on GitHub.
function readDepartment(id: DepartmentId): Department {
  const page = readFileSync(join(root, 'departments', id, 'README.md'), 'utf8')
  const question = page.match(/^\*\*(.+\?)\*\*\s*$/m)?.[1] ?? ''
  const section = page.split('## Идеи для инструментов')[1]?.split('## ')[0] ?? ''
  const ideas = Array.from(section.matchAll(/^\*\*(.+?)\.\*\* (.+)$/gm),
    ([, name, description]) => ({ name: name!, description: description!.trim() }))
  return { id, name: departmentNames[id], question, ideas }
}

export function createServer(databasePath: string) {
  const app = Fastify({ bodyLimit: 4096 })
  const db = new DatabaseSync(databasePath)
  app.addHook('onClose', async () => db.close())
  db.exec(`
    CREATE TABLE IF NOT EXISTS demo_profile (
      id INTEGER PRIMARY KEY CHECK(id = 1), name TEXT NOT NULL
    );
    INSERT OR IGNORE INTO demo_profile VALUES(1, 'Алексей');
  `)
  const departments = (Object.keys(departmentNames) as DepartmentId[]).map(readDepartment)
  function workspace(): Workspace {
    const row = db.prepare('SELECT name FROM demo_profile WHERE id = 1').get()
    return { name: String(row?.name), departments }
  }

  app.register(cookie)
  // Demo only. A first visit opens the demo, and signing out persists per browser.
  app.register(async api => {
    api.addHook('onRequest', async (request, reply) => {
      reply.header('Cache-Control', 'no-store')
      if (request.method !== 'GET' && request.headers['content-type'] !== 'application/json') {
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
      db.prepare('UPDATE demo_profile SET name = ? WHERE id = 1').run(request.body.name.trim())
      return workspace()
    })
  }, { prefix: '/api' })

  const dist = join(root, 'apps/web/dist')
  if (existsSync(join(dist, 'index.html'))) app.register(serveStatic, { root: dist })
  return app
}
