import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createServer } from './server'

const folder = fileURLToPath(new URL('../../../data/', import.meta.url))
mkdirSync(folder, { recursive: true })
const app = createServer(join(folder, 'mp.sqlite'))
const address = await app.listen({ port: Number(process.env.PORT ?? 8790), host: '127.0.0.1' })
console.log('MP Management', address)
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { void app.close() })
}
