import type { CourseModule } from '../../modules'
import { AGENTS, RULES, runHeadquarters } from './agents'

export default {
  title: "Штаб агентов",
  department: 'ai-agents',
  async register(api, db) {
    // Реестр и регламенты — без прогона: экран рисует граф сразу при открытии.
    api.get('/agents', async () => ({ agents: AGENTS, rules: RULES }))

    api.post<{ Body: Record<string, never> }>('/run', {
      schema: { body: { type: 'object', additionalProperties: false, properties: {} } },
    }, async () => runHeadquarters(db))
  },
} satisfies CourseModule
