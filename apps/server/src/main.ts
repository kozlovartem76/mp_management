import { createServer } from './server'

const app = createServer()
const address = await app.listen({ port: Number(process.env.PORT ?? 8790), host: '127.0.0.1' })
console.log('MP Management', address)
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { void app.close() })
}
