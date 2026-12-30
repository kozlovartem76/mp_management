import type { FastifyReply } from 'fastify'
import { paymentStatuses, reportPeriods, type ReportPeriod } from '@mp/core'
import type { CourseModule } from '../../modules'
import { cashflow, pnl, reportRange, unitEconomics, type Filter } from './queries'
import {
  addPayment, latestDay, paymentCalendar, removePayment, updatePayment,
  type PaymentInput, type PaymentPatch,
} from './calendar'

const date = { type: 'string', format: 'date', pattern: '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' }
const querystring = {
  type: 'object',
  properties: {
    from: date,
    to: date,
    storeId: { type: 'integer', minimum: 1, maximum: 2147483647 },
  },
}
const withGrouping = {
  type: 'object',
  properties: { ...querystring.properties, groupBy: { type: 'string', enum: [...reportPeriods] } },
}

const id = {
  type: 'object', required: ['id'],
  properties: { id: { type: 'integer', minimum: 1, maximum: 2147483647 } },
}
// Суммы принимаем только целыми копейками: дробный рубль в JSON — источник расхождений.
const payment = {
  type: 'object', additionalProperties: false,
  required: ['counterparty', 'itemCode', 'direction', 'dueOn', 'amountKopecks'],
  properties: {
    counterparty: { type: 'string', minLength: 1, maxLength: 80, pattern: '\\S' },
    itemCode: { type: 'string', pattern: '^[a-z][a-z0-9_]{1,39}$' },
    direction: { type: 'string', enum: ['in', 'out'] },
    dueOn: date,
    amountKopecks: { type: 'integer', minimum: 1, maximum: 1_000_000_000_000 },
    note: { type: 'string', maxLength: 200 },
  },
}

type Query = { from?: string; to?: string; storeId?: number; groupBy?: ReportPeriod }
type Request = { Querystring: Query }

export default {
  title: "Финансовые отчёты",
  department: 'finance',
  async register(api, db) {
    // Период по умолчанию — весь, за который есть данные: учебная фикстура короткая,
    // и пустой экран на старте выглядел бы как поломка.
    async function filter(query: Query, reply: FastifyReply): Promise<Filter | null> {
      const range = await reportRange(db)
      const today = new Date().toISOString().slice(0, 10)
      const from = query.from ?? range?.from ?? today
      const to = query.to ?? range?.to ?? today
      if (from > to) {
        reply.code(400).send({ message: 'Проверьте период: начало позже конца.' })
        return null
      }
      const storeId = query.storeId ?? null
      if (storeId !== null) {
        const store = await db.query('SELECT 1 FROM stores WHERE id = $1', [storeId])
        if (!store.rowCount) {
          reply.code(404).send({ message: 'Магазин не найден' })
          return null
        }
      }
      return { from, to, storeId }
    }

    api.get('/range', async () => await reportRange(db))

    api.get<Request>('/pnl', { schema: { querystring: withGrouping } }, async (request, reply) => {
      const scope = await filter(request.query, reply)
      if (!scope) return reply
      return pnl(db, scope, request.query.groupBy ?? 'day')
    })

    api.get<Request>('/cashflow', { schema: { querystring } }, async (request, reply) => {
      const scope = await filter(request.query, reply)
      if (!scope) return reply
      return cashflow(db, scope)
    })

    api.get<Request>('/unit-economics', { schema: { querystring } }, async (request, reply) => {
      const scope = await filter(request.query, reply)
      if (!scope) return reply
      return unitEconomics(db, scope)
    })

    // Справочник статей нужен форме добавления платежа.
    api.get('/items', async () => (await db.query(
      'SELECT code, name, kind FROM finance_reports_items ORDER BY sort')).rows)

    api.get<{ Querystring: { asOf?: string } }>('/calendar', {
      schema: { querystring: { type: 'object', properties: { asOf: date } } },
    }, async request => paymentCalendar(db, request.query.asOf))

    api.post<{ Body: PaymentInput }>('/payments', { schema: { body: payment } },
      async (request, reply) => {
        const created = await addPayment(db, request.body, await latestDay(db))
        if (!created) return reply.code(400).send({ message: 'Неизвестная статья платежа.' })
        return reply.code(201).send(created)
      })

    api.patch<{ Params: { id: number }; Body: PaymentPatch }>('/payments/:id', {
      schema: {
        params: id,
        body: { type: 'object', additionalProperties: false, minProperties: 1,
          properties: { status: { type: 'string', enum: [...paymentStatuses] }, dueOn: date } },
      },
    }, async (request, reply) => {
      const updated = await updatePayment(db, request.params.id, request.body, await latestDay(db))
      if (updated === 'locked') {
        return reply.code(409).send({ message: 'Оплаченный платёж нельзя перенести. Сначала верните его в план.' })
      }
      if (!updated) return reply.code(404).send({ message: 'Платёж не найден. Обновите страницу.' })
      return updated
    })

    api.delete<{ Params: { id: number } }>('/payments/:id', { schema: { params: id } },
      async (request, reply) => {
        const removed = await removePayment(db, request.params.id)
        if (!removed) return reply.code(404).send({ message: 'Платёж не найден. Обновите страницу.' })
        return reply.code(204).send()
      })
  },
} satisfies CourseModule
