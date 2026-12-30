import { expect, test } from 'vitest'
import type { CardSummary, CardTestResult, CardVersion } from '@mp/core'
import { testServer } from '../../testing'

const base = '/api/v1/modules/design-ab'

// Номер проверки берём из списка карточек, а не из фикстуры: тест не должен
// разваливаться от того, в каком порядке база раздала идентификаторы.
async function resultFor(api: Awaited<ReturnType<typeof testServer>>['api'], sku: string, store: string) {
  const cards: CardSummary[] = (await api.inject(base + '/cards')).json()
  const card = cards.find(item => item.sku === sku && item.storeName === store)
  expect(card?.testId).toBeTruthy()
  const response = await api.inject(`${base}/tests/${card!.testId}`)
  expect(response.statusCode).toBe(200)
  return response.json() as CardTestResult
}

test('карточки отдают воронку и ссылку на проверку', async () => {
  const { api, close } = await testServer()
  try {
    const response = await api.inject(base + '/cards')
    expect(response.statusCode).toBe(200)
    const cards: CardSummary[] = response.json()
    expect(cards).toHaveLength(4)
    for (const card of cards) {
      expect(card.impressions).toBeGreaterThan(0)
      expect(card.ctr).toBeGreaterThan(0)
      expect(card.versions).toBe(1)
      expect(card.testId).toBeTruthy()
    }
    const box = cards.find(card => card.sku === 'BOX-03')!
    expect(box.impressions).toBe(10500)
    expect(box.cardOpens).toBe(470)
  } finally { await close() }
})

test('чистый тест: обложка подняла CTR, но карточка перестала убеждать', async () => {
  const { api, close } = await testServer()
  try {
    const result = await resultFor(api, 'BOX-03', 'Демо · Юг')
    expect(result.guardrails).toEqual([])
    expect(result.verdict).toBe('mixed')

    const ctr = result.metrics.find(m => m.key === 'ctr')!
    expect(ctr.before).toBeCloseTo(0.038, 4)
    expect(ctr.after).toBeCloseTo(0.052, 4)
    expect(ctr.significant).toBe(true)

    const cart = result.metrics.find(m => m.key === 'cart')!
    expect(cart.before).toBeCloseTo(0.2222, 4)
    expect(cart.after).toBeCloseTo(0.1197, 4)
    expect(cart.significant).toBe(true)

    // Заказов на окно всего десять: по ним значимости не бывает, и модуль
    // обязан сказать об этом прямо, а не выдать шум за вывод.
    const order = result.metrics.find(m => m.key === 'order')!
    expect(order.significant).toBe(false)

    expect(result.nextStep).toContain('инфографику')
    expect(result.before.impressions).toBe(4500)
    expect(result.after.impressions).toBe(4500)
  } finally { await close() }
})

test('дефицит и скачок рекламы снимают результат с зачёта', async () => {
  const { api, close } = await testServer()
  try {
    const result = await resultFor(api, 'CUP-01', 'Демо · Север')
    expect(result.guardrails.map(item => item.code)).toEqual(['stock_out', 'ad_spike'])
    expect(result.verdict).toBe('blocked')
    expect(result.summary).toContain('не засчитан')
    // Цифры не прячем: рост заказов с 10 до 15 виден, но верить ему нельзя.
    expect(result.before.unitsSold).toBe(10)
    expect(result.after.unitsSold).toBe(15)
    expect(result.before.minStockUnits).toBeGreaterThan(0)
    expect(result.after.minStockUnits).toBe(0)
    expect(result.guardrails[0]!.text).toContain('после публикации')
  } finally { await close() }
})

test('на малом трафике разница остаётся шумом и модуль считает, сколько не хватает', async () => {
  const { api, close } = await testServer()
  try {
    const result = await resultFor(api, 'BAG-02', 'Демо · Север')
    expect(result.guardrails).toEqual([])
    expect(result.verdict).toBe('inconclusive')
    expect(result.metrics.every(metric => !metric.significant)).toBe(true)
    expect(result.summary).toContain('в пределах шума')
    expect(result.nextStep).toMatch(/показов на окно/)
    // Честный ответ: на таком потоке проверка займёт месяцы.
    expect(result.nextStep).toContain('так не проверить')
  } finally { await close() }
})

test('значимое падение CTR рекомендует откатить версию', async () => {
  const { api, close } = await testServer()
  try {
    const result = await resultFor(api, 'CUP-01', 'Демо · Юг')
    expect(result.guardrails).toEqual([])
    expect(result.verdict).toBe('rollback')
    const ctr = result.metrics.find(m => m.key === 'ctr')!
    expect(ctr.before).toBeCloseTo(0.05, 4)
    expect(ctr.after).toBeCloseTo(0.0359, 4)
    expect(ctr.significant).toBe(true)
    expect(ctr.relative).toBeLessThan(-0.25)
    expect(result.nextStep).toContain('Вернуть предыдущую версию')
    expect(result.revenuePerMilleAfter).toBeLessThan(result.revenuePerMilleBefore!)
  } finally { await close() }
})

test('версия добавляется в журнал и читается обратно', async () => {
  const { api, close } = await testServer()
  try {
    const created = await api.inject({
      method: 'POST', url: base + '/versions',
      payload: {
        productId: 4, publishedOn: '2026-01-10', author: 'Марина',
        hypothesis: 'Вынести объём отделений на второй слайд',
        changes: ['infographic', 'attributes'],
      },
    })
    expect(created.statusCode).toBe(200)
    const version = created.json() as CardVersion
    expect(version.versionNo).toBe(2)
    expect(version.changes).toEqual(['infographic', 'attributes'])

    const journal: CardVersion[] = (await api.inject(base + '/versions?productId=4')).json()
    expect(journal.map(item => item.versionNo)).toEqual([2, 1])
    const cards: CardSummary[] = (await api.inject(base + '/cards')).json()
    expect(cards.find(card => card.productId === 4)!.versions).toBe(2)
  } finally { await close() }
})

test('вторая версия в тот же день отклоняется', async () => {
  const { api, close } = await testServer()
  try {
    const payload = {
      productId: 1, publishedOn: '2026-01-04', author: 'Пётр',
      hypothesis: 'Ещё одна правка в тот же день', changes: ['title'],
    }
    const response = await api.inject({ method: 'POST', url: base + '/versions', payload })
    expect(response.statusCode).toBe(409)
    expect(response.json().message).toContain('неразличимыми')
  } finally { await close() }
})

test('неверные входные данные и чужие сущности', async () => {
  const { api, close } = await testServer()
  try {
    const missing = await api.inject({
      method: 'POST', url: base + '/versions',
      payload: { productId: 9999, publishedOn: '2026-02-01', author: 'Марина',
        hypothesis: 'Товара нет', changes: ['video'] },
    })
    expect(missing.statusCode).toBe(404)

    const unknownChange = await api.inject({
      method: 'POST', url: base + '/versions',
      payload: { productId: 1, publishedOn: '2026-02-01', author: 'Марина',
        hypothesis: 'Неизвестный элемент', changes: ['price'] },
    })
    expect(unknownChange.statusCode).toBe(400)

    const reversed = await api.inject({
      method: 'POST', url: base + '/tests',
      payload: { versionId: 1, beforeFrom: '2026-01-03', beforeTo: '2026-01-01',
        afterFrom: '2026-01-05', afterTo: '2026-01-07' },
    })
    expect(reversed.statusCode).toBe(400)
    expect(reversed.json().message).toContain('начало позже конца')

    const overlap = await api.inject({
      method: 'POST', url: base + '/tests',
      payload: { versionId: 1, beforeFrom: '2026-01-01', beforeTo: '2026-01-05',
        afterFrom: '2026-01-03', afterTo: '2026-01-07' },
    })
    expect(overlap.statusCode).toBe(400)

    expect((await api.inject(base + '/tests/9999')).statusCode).toBe(404)
  } finally { await close() }
})

test('день публикации нельзя включать в окно сравнения', async () => {
  const { api, close } = await testServer()
  try {
    const version = await api.inject({
      method: 'POST', url: base + '/versions',
      payload: { productId: 2, publishedOn: '2026-01-20', author: 'Марина',
        hypothesis: 'Новое видео', changes: ['video'] },
    })
    const versionId = (version.json() as CardVersion).id

    const dirty = await api.inject({
      method: 'POST', url: base + '/tests',
      payload: { versionId, beforeFrom: '2026-01-17', beforeTo: '2026-01-20',
        afterFrom: '2026-01-21', afterTo: '2026-01-23' },
    })
    expect(dirty.statusCode).toBe(400)
    expect(dirty.json().message).toContain('День публикации')

    const clean = await api.inject({
      method: 'POST', url: base + '/tests',
      payload: { versionId, beforeFrom: '2026-01-17', beforeTo: '2026-01-19',
        afterFrom: '2026-01-21', afterTo: '2026-01-23' },
    })
    expect(clean.statusCode).toBe(201)
    // Окна без данных не должны ронять расчёт.
    const created = clean.json() as CardTestResult
    expect(created.before.impressions).toBe(0)
    expect(created.metrics.every(metric => metric.before === null)).toBe(true)
    expect(created.verdict).toBe('blocked')
  } finally { await close() }
})

test('выход из демо закрывает все маршруты модуля', async () => {
  const { api, close } = await testServer()
  try {
    const cookies = { demo: 'out' }
    for (const url of [base + '/cards', base + '/versions', base + '/tests', base + '/tests/1']) {
      expect((await api.inject({ url, cookies })).statusCode).toBe(401)
    }
    const post = await api.inject({
      method: 'POST', url: base + '/versions', cookies,
      payload: { productId: 1, publishedOn: '2026-03-01', author: 'Марина',
        hypothesis: 'После выхода', changes: ['video'] },
    })
    expect(post.statusCode).toBe(401)
  } finally { await close() }
})
