import { cardChanges, type CardChange } from '@mp/core'
import type { CourseModule } from '../../modules'
import { addVersion, cards, testResult, tests, versions } from './queries'

const date = { type: 'string', format: 'date', pattern: '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' }
const productId = { type: 'integer', minimum: 1, maximum: 2147483647 }

const versionBody = {
  type: 'object',
  required: ['productId', 'publishedOn', 'hypothesis', 'author', 'changes'],
  additionalProperties: false,
  properties: {
    productId,
    publishedOn: date,
    hypothesis: { type: 'string', minLength: 1, maxLength: 200, pattern: '\\S' },
    author: { type: 'string', minLength: 1, maxLength: 40, pattern: '\\S' },
    // uniqueItems проверяем схемой: в CHECK таблицы подзапрос за дубликатами не поставить.
    changes: {
      type: 'array', minItems: 1, maxItems: cardChanges.length, uniqueItems: true,
      items: { type: 'string', enum: [...cardChanges] },
    },
  },
}

const testBody = {
  type: 'object',
  required: ['versionId', 'beforeFrom', 'beforeTo', 'afterFrom', 'afterTo'],
  additionalProperties: false,
  properties: {
    versionId: productId,
    beforeFrom: date, beforeTo: date, afterFrom: date, afterTo: date,
  },
}

type VersionInput = {
  productId: number; publishedOn: string; hypothesis: string; author: string; changes: CardChange[]
}
type TestInput = {
  versionId: number; beforeFrom: string; beforeTo: string; afterFrom: string; afterTo: string
}

const UNIQUE_VIOLATION = '23505'

export default {
  title: 'Проверка изменений карточки',
  department: 'design',
  async register(api, db) {
    api.get('/cards', async () => cards(db))

    api.get<{ Querystring: { productId?: number } }>('/versions', {
      schema: { querystring: { type: 'object', properties: { productId } } },
    }, async request => versions(db, request.query.productId))

    api.post<{ Body: VersionInput }>('/versions', { schema: { body: versionBody } },
      async (request, reply) => {
        const product = await db.query('SELECT 1 FROM products WHERE id = $1', [request.body.productId])
        if (!product.rowCount) return reply.code(404).send({ message: 'Товар не найден' })
        try {
          return await addVersion(db, request.body)
        } catch (error) {
          if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
            return reply.code(409).send({
              message: 'По этому товару уже есть версия с такой датой публикации. '
                + 'Две правки в один день делают окна сравнения неразличимыми.',
            })
          }
          throw error
        }
      })

    api.get('/tests', async () => tests(db))

    api.post<{ Body: TestInput }>('/tests', { schema: { body: testBody } },
      async (request, reply) => {
        const { versionId, beforeFrom, beforeTo, afterFrom, afterTo } = request.body
        if (beforeFrom > beforeTo || afterFrom > afterTo) {
          return reply.code(400).send({ message: 'Проверьте окна: начало позже конца.' })
        }
        if (beforeTo >= afterFrom) {
          return reply.code(400).send({ message: 'Окно «после» должно начинаться позже окна «до».' })
        }
        const version = await db.query(
          'SELECT to_char(published_on, \'YYYY-MM-DD\') AS day FROM design_ab_versions WHERE id = $1',
          [versionId])
        if (!version.rowCount) return reply.code(404).send({ message: 'Версия не найдена' })
        const published = version.rows[0].day
        // День публикации в окне загрязняет его: часть показов пришлась на старую карточку.
        if (published >= beforeFrom && published <= beforeTo) {
          return reply.code(400).send({ message: 'День публикации попал в окно «до». Сдвиньте границу.' })
        }
        if (published >= afterFrom && published <= afterTo) {
          return reply.code(400).send({ message: 'День публикации попал в окно «после». Сдвиньте границу.' })
        }
        try {
          const { rows } = await db.query(`
            INSERT INTO design_ab_tests (version_id, before_from, before_to, after_from, after_to)
            VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [versionId, beforeFrom, beforeTo, afterFrom, afterTo])
          return reply.code(201).send(await testResult(db, rows[0].id))
        } catch (error) {
          if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
            return reply.code(409).send({ message: 'По этой версии проверка уже заведена.' })
          }
          throw error
        }
      })

    api.get<{ Params: { testId: number } }>('/tests/:testId', {
      schema: { params: { type: 'object', required: ['testId'], properties: { testId: productId } } },
    }, async (request, reply) => {
      const result = await testResult(db, request.params.testId)
      if (!result) return reply.code(404).send({ message: 'Проверка не найдена' })
      return result
    })
  },
} satisfies CourseModule
