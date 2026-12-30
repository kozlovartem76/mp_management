import { expect, test } from 'vitest'
import { testServer } from '../../testing'
import type { Agent, Call, Finding, Rule, RunResult } from './agents'

const agentsUrl = '/api/v1/modules/oked34-agents/agents'
const runUrl = '/api/v1/modules/oked34-agents/run'
const run = { method: 'POST' as const, url: runUrl,
  headers: { 'content-type': 'application/json' }, payload: '{}' }

const call = (result: RunResult, id: Call['ruleId']) =>
  result.calls.find(item => item.ruleId === id)
const node = (result: RunResult, id: string) =>
  result.nodes.find(item => item.agentId === id)
const titled = (findings: Finding[], part: string) =>
  findings.find(finding => finding.title.includes(part))

test('реестр отдаёт трёх агентов и три регламента', async () => {
  const { api, close } = await testServer()
  try {
    const result = await api.inject(agentsUrl)
    expect(result.statusCode).toBe(200)
    const { agents, rules } = result.json() as { agents: Agent[]; rules: Rule[] }

    expect(agents.map(agent => agent.id))
      .toEqual(['fin-director', 'morning-director', 'ad-auditor'])
    // Иерархия: финдиректор наверху, аудитор подчинён утреннему директору.
    expect(agents.map(agent => [agent.level, agent.reportsTo]))
      .toEqual([[0, null], [1, 'fin-director'], [2, 'morning-director']])

    expect(rules.map(rule => [rule.id, rule.from, rule.to])).toEqual([
      ['R1', 'fin-director', 'morning-director'],
      ['R2', 'morning-director', 'ad-auditor'],
      ['R3', 'fin-director', 'ad-auditor'],
    ])
  } finally { await close() }
})

test('обход исполняет все три регламента на учебных данных', async () => {
  const { api, close } = await testServer()
  try {
    const result = (await api.inject(run)).json() as RunResult
    expect(result.asOf).toBe('2026-01-07')

    expect(call(result, 'R1')?.fired).toBe(true)
    expect(call(result, 'R2')?.fired).toBe(true)
    expect(call(result, 'R2')?.subjects).toEqual(['Сумка для ланча'])
    expect(call(result, 'R3')?.fired).toBe(true)
    expect(call(result, 'R3')?.subjects).toEqual(['Термокружка 450 мл'])

    // Аудитора в один обход позвали двое разных начальников.
    expect(node(result, 'ad-auditor')?.calledBy).toEqual(['R2', 'R3'])
    expect(node(result, 'morning-director')?.calledBy).toEqual(['R1'])
  } finally { await close() }
})

test('аудитор называет причину по каждому переданному товару', async () => {
  const { api, close } = await testServer()
  try {
    const result = (await api.inject(run)).json() as RunResult
    const findings = node(result, 'ad-auditor')?.findings ?? []
    expect(findings).toHaveLength(3)

    const empty = titled(findings, 'реклама на пустом складе')
    expect(empty?.level).toBe('critical')
    expect(empty?.productId).toBe(1)
    expect(empty?.riskKopecks).toBe(32000)
    expect(empty?.detail).toContain('7 января')
    expect(empty?.detail).toContain('320 ₽')

    const idle = titled(findings, 'показы без единой продажи')
    expect(idle?.productId).toBe(2)
    expect(idle?.riskKopecks).toBe(12000)
    expect(idle?.detail).toContain('2 января')
    expect(idle?.detail).toContain('Дело не в наличии')

    const acos = titled(findings, 'ДРР')
    expect(acos?.productId).toBe(2)
    expect(acos?.title).toContain('12,2%')
    expect(acos?.riskKopecks).toBe(16000)
  } finally { await close() }
})

test('финдиректор считает деньги под риском', async () => {
  const { api, close } = await testServer()
  try {
    const result = (await api.inject(run)).json() as RunResult
    // 320 ₽ показов на пустом складе + 120 ₽ дня без продаж.
    expect(result.totals.wastedKopecks).toBe(44000)
    // Термокружка: 30 шт. за 7 дней по 1200 ₽ — это 5 142,86 ₽ в день.
    expect(result.totals.lostRevenueKopecks).toBe(514286)
    expect(result.totals.riskKopecks).toBe(558286)
    // В ru-RU разряды разделяет неразрывный пробел, а не обычный.
    expect(result.verdict).toContain('5\u00a0583 ₽')

    const findings = node(result, 'fin-director')?.findings ?? []
    expect(titled(findings, 'Реклама без отдачи')?.riskKopecks).toBe(44000)
    expect(titled(findings, 'упускаем')?.title).toContain('Термокружка 450 мл')
  } finally { await close() }
})

test('несработавший регламент остаётся в журнале с причиной', async () => {
  const { api, db, close } = await testServer()
  try {
    // Выключаем рекламу целиком: поводов звать аудитора не остаётся.
    await db.query('UPDATE daily_metrics SET ad_spend_kopecks = 0')
    const result = (await api.inject(run)).json() as RunResult

    expect(call(result, 'R1')?.fired).toBe(true)
    expect(call(result, 'R2')?.fired).toBe(false)
    expect(call(result, 'R2')?.note).toContain('передавать нечего')
    expect(call(result, 'R3')?.fired).toBe(false)
    expect(call(result, 'R3')?.note).toContain('нулевом остатке нет')

    const auditor = node(result, 'ad-auditor')
    expect(auditor?.status).toBe('idle')
    expect(auditor?.calledBy).toEqual([])
    expect(auditor?.findings).toHaveLength(0)
    expect(result.totals.wastedKopecks).toBe(0)
  } finally { await close() }
})

test('выход из демо закрывает штаб', async () => {
  const { api, close } = await testServer()
  try {
    expect((await api.inject({ url: agentsUrl, cookies: { demo: 'out' } })).statusCode).toBe(401)
    expect((await api.inject({ ...run, cookies: { demo: 'out' } })).statusCode).toBe(401)
  } finally { await close() }
})
