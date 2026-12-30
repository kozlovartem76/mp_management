import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, TriangleAlert, Wallet } from 'lucide-react'
import type {
  CashflowReport, PnlReport, ReportPeriod, ReportRange, Store, UnitEconomicsReport,
} from '@mp/core'
import { money, percent, periodTitle, signed } from './format'
import Calendar from './Calendar'
import './report.css'

type Tab = 'pnl' | 'cashflow' | 'unit-economics' | 'calendar'
const tabs: { id: Tab; title: string; hint: string }[] = [
  { id: 'pnl', title: 'ОПиУ', hint: 'Прибыль по начислению: когда доход и расход признаны' },
  { id: 'cashflow', title: 'ДДС', hint: 'Движение денег по оплате: когда деньги пришли и ушли' },
  { id: 'unit-economics', title: 'Юнит-экономика', hint: 'Прибыль по каждому артикулу за период' },
  { id: 'calendar', title: 'Платёжный календарь', hint: 'Кому и когда платить и хватит ли денег' },
]
const groupings: { id: ReportPeriod; title: string }[] = [
  { id: 'day', title: 'По дням' },
  { id: 'week', title: 'По неделям' },
  { id: 'month', title: 'По месяцам' },
]

async function load<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch('/api/v1/modules/finance-reports' + path,
    { signal, cache: 'no-store', redirect: 'error' })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.message || 'Не удалось загрузить отчёт. Повторите попытку.')
  }
  return response.json()
}

function Warnings({ items }: { items: string[] }) {
  if (!items.length) return null
  return <div className="report-warnings">
    <TriangleAlert size={18} />
    <ul>{items.map(text => <li key={text}>{text}</li>)}</ul>
  </div>
}

function Pnl({ report, groupBy }: { report: PnlReport; groupBy: ReportPeriod }) {
  const [collapsed, setCollapsed] = useState<string[]>([])
  // Строки уровня 1 принадлежат ближайшему блоку выше: порядок задаёт сервер.
  const owners = useMemo(() => {
    let current = ''
    return report.rows.map(row => (row.level === 0 ? (current = row.code) : current))
  }, [report.rows])

  return <>
    <Warnings items={report.warnings} />
    <div className="report-scroll">
      <table className="report">
        <thead>
          <tr>
            <th scope="col">Статья</th>
            {report.periods.map(period => <th key={period} scope="col">{periodTitle(period, groupBy)}</th>)}
            <th scope="col" className="total">Итого</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row, index) => {
            const owner = owners[index] ?? ''
            const group = row.level === 0 && row.code.startsWith('group_')
            if (row.level === 1 && collapsed.includes(owner)) return null
            return <tr key={row.code} className={
              (row.kind === 'subtotal' ? 'subtotal' : '') + (row.level ? ' child' : '')}>
              <th scope="row">
                {group ? <button type="button" aria-expanded={!collapsed.includes(row.code)}
                  onClick={() => setCollapsed(list => list.includes(row.code)
                    ? list.filter(code => code !== row.code) : [...list, row.code])}>
                  {collapsed.includes(row.code) ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                  {row.name}
                </button> : row.name}
              </th>
              {report.periods.map(period => {
                const value = row.byPeriod[period] ?? 0
                return <td key={period} className={value < 0 ? 'negative' : undefined}>
                  {signed(value, row.kind)}
                </td>
              })}
              <td className={'total' + (row.total < 0 ? ' negative' : '')}>{signed(row.total, row.kind)}</td>
            </tr>
          })}
        </tbody>
      </table>
    </div>
    {report.rates && <p className="report-note">
      Ставки учебных начислений: УСН {report.rates.usnPercent}%, НДС {report.rates.vatPercent}%,
      эквайринг {report.rates.acquiringPercent}%, выплата маркетплейса через {report.rates.payoutLagDays} дней.
      Расходы показаны со знаком минус, промежуточные итоги выделены.
    </p>}
  </>
}

function Cashflow({ report }: { report: CashflowReport }) {
  return <>
    <Warnings items={report.warnings} />
    {report.openingKopecks !== null && <div className="report-balance">
      <div><span>Остаток на начало</span><strong>{money(report.openingKopecks)}</strong></div>
      <div><span>Остаток на конец</span><strong>{money(report.closingKopecks!)}</strong></div>
    </div>}
    <div className="report-scroll">
      <table className="report">
        <thead>
          <tr><th scope="col">Статья</th><th scope="col" className="total">Сумма</th></tr>
        </thead>
        <tbody>
          {report.rows.map(row => <tr key={row.code + row.kind}
            className={(row.kind === 'subtotal' ? 'subtotal' : '') + (row.level ? ' child' : '')}>
            <th scope="row">{row.name}</th>
            <td className={'total' + (row.total < 0 ? ' negative' : '')}>{signed(row.total, row.kind)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <p className="report-note">
      Маркетплейс перечисляет выручку за вычетом удержаний, поэтому комиссия, логистика
      и эквайринг здесь отдельными расходами не повторяются — они уже вычтены из поступления.
    </p>
  </>
}

const columns: { key: keyof UnitEconomicsReport['totals']; title: string; expense?: boolean }[] = [
  { key: 'unitsSold', title: 'Продано, шт' },
  { key: 'revenueKopecks', title: 'Выручка' },
  { key: 'returnsKopecks', title: 'Возвраты', expense: true },
  { key: 'cogsKopecks', title: 'Себестоимость', expense: true },
  { key: 'commissionKopecks', title: 'Комиссия', expense: true },
  { key: 'logisticsKopecks', title: 'Логистика', expense: true },
  { key: 'acquiringKopecks', title: 'Эквайринг', expense: true },
  { key: 'adsKopecks', title: 'Реклама', expense: true },
]

function UnitEconomics({ report }: { report: UnitEconomicsReport }) {
  const net = (row: UnitEconomicsReport['totals']) => row.revenueKopecks - row.returnsKopecks
  const cell = (row: UnitEconomicsReport['totals'], column: typeof columns[number]) =>
    column.key === 'unitsSold'
      ? row.unitsSold || '—'
      : signed(row[column.key], column.expense ? 'expense' : 'income')

  if (!report.rows.length) {
    return <>
      <Warnings items={report.warnings} />
      <p>За выбранный период продаж нет. Измените период.</p>
    </>
  }
  return <>
    <Warnings items={report.warnings} />
    <div className="report-scroll">
      <table className="report wide">
        <thead>
          <tr>
            <th scope="col">Артикул</th>
            {columns.map(column => <th key={column.key} scope="col">{column.title}</th>)}
            <th scope="col" className="total">Маржа</th>
            <th scope="col">Маржинальность</th>
            <th scope="col">ROI рекламы</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map(row => <tr key={row.productId}>
            <th scope="row">
              <strong>{row.sku}</strong>
              <span>{row.productName} · {row.storeName}</span>
            </th>
            {columns.map(column => <td key={column.key}>{cell(row, column)}</td>)}
            <td className={'total' + (row.marginKopecks < 0 ? ' negative' : '')}>
              {money(row.marginKopecks)}
            </td>
            <td className={row.marginKopecks < 0 ? 'negative' : undefined}>
              {percent(row.marginKopecks, net(row))}
            </td>
            <td className={row.marginKopecks < 0 ? 'negative' : undefined}>
              {percent(row.marginKopecks, row.adsKopecks)}
            </td>
          </tr>)}
          <tr className="subtotal">
            <th scope="row">Итого по всем артикулам</th>
            {columns.map(column => <td key={column.key}>{cell(report.totals, column)}</td>)}
            <td className={'total' + (report.totals.marginKopecks < 0 ? ' negative' : '')}>
              {money(report.totals.marginKopecks)}
            </td>
            <td>{percent(report.totals.marginKopecks, net(report.totals))}</td>
            <td>{percent(report.totals.marginKopecks, report.totals.adsKopecks)}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p className="report-note">
      Маржа — выручка за вычетом возвратов, себестоимости, комиссии, логистики, эквайринга
      и рекламы. Постоянные расходы и налоги по артикулам не распределяются: они в ОПиУ.
    </p>
  </>
}

export default function FinanceReports() {
  const [tab, setTab] = useState<Tab>('pnl')
  const [groupBy, setGroupBy] = useState<ReportPeriod>('day')
  const [stores, setStores] = useState<Store[]>([])
  const [storeId, setStoreId] = useState('')
  const [range, setRange] = useState<ReportRange>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  // Отчёт храним вместе с вкладкой, для которой он загружен: иначе первый кадр
  // после переключения отрисовал бы данные прошлого отчёта в чужой таблице.
  const [report, setReport] = useState<{
    tab: Tab; data: PnlReport | CashflowReport | UnitEconomicsReport
  }>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      load<ReportRange>('/range', controller.signal),
      fetch('/api/v1/stores', { signal: controller.signal, cache: 'no-store' })
        .then(response => response.json() as Promise<Store[]>),
    ]).then(([available, list]) => {
      setStores(list)
      setRange(available)
      if (available) {
        setFrom(available.from)
        setTo(available.to)
      }
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Нет связи с сервером.')
    })
    return () => controller.abort()
  }, [])

  const query = useMemo(() => {
    const search = new URLSearchParams()
    if (from) search.set('from', from)
    if (to) search.set('to', to)
    if (storeId) search.set('storeId', storeId)
    if (tab === 'pnl') search.set('groupBy', groupBy)
    return search.toString()
  }, [from, to, storeId, groupBy, tab])

  const refresh = useCallback((signal: AbortSignal) => {
    if (tab === 'calendar' || !from || !to) return
    setPending(true)
    setError('')
    // Старый ответ не должен перезаписать свежий: каждый запрос со своим контроллером.
    load<PnlReport | CashflowReport | UnitEconomicsReport>('/' + tab + '?' + query, signal)
      .then(data => { setReport({ tab, data }); setPending(false) })
      .catch(failure => {
        if (signal.aborted) return
        setReport(undefined)
        setPending(false)
        setError(failure instanceof Error ? failure.message : 'Не удалось загрузить отчёт.')
      })
  }, [tab, query, from, to])

  useEffect(() => {
    const controller = new AbortController()
    refresh(controller.signal)
    return () => controller.abort()
  }, [refresh])

  return <section className="finance-reports">
    <nav className="report-tabs" aria-label="Отчёты">
      {tabs.map(item => <button key={item.id} type="button" title={item.hint}
        aria-current={tab === item.id ? 'page' : undefined}
        onClick={() => setTab(item.id)}>{item.title}</button>)}
    </nav>
    <p className="report-lead">{tabs.find(item => item.id === tab)!.hint}.</p>

    {tab !== 'calendar' && <div className="report-filters">
      <label>Период с
        <input type="date" value={from} max={to || undefined} min={range?.from}
          onChange={event => setFrom(event.target.value)} />
      </label>
      <label>по
        <input type="date" value={to} min={from || range?.from} max={range?.to}
          onChange={event => setTo(event.target.value)} />
      </label>
      <label>Магазин
        <select value={storeId} onChange={event => setStoreId(event.target.value)}>
          <option value="">Все магазины</option>
          {stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}
        </select>
      </label>
      {tab === 'pnl' && <label>Группировка
        <select value={groupBy} onChange={event => setGroupBy(event.target.value as ReportPeriod)}>
          {groupings.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
      </label>}
    </div>}

    {tab === 'calendar' ? <Calendar /> : <>
    {error && <p role="alert" className="report-error">{error}</p>}
    {!error && (pending || report?.tab !== tab) && <p className="report-pending">Считаем отчёт…</p>}
    {!error && !pending && report?.tab === tab && (
      tab === 'pnl' ? <Pnl report={report.data as PnlReport} groupBy={groupBy} /> :
      tab === 'cashflow' ? <Cashflow report={report.data as CashflowReport} /> :
      <UnitEconomics report={report.data as UnitEconomicsReport} />
    )}
    {!range && !error && !pending && <p className="report-note">
      <Wallet size={16} /> Финансовых данных пока нет. Примените миграции модуля командой <code>pnpm db:migrate</code>.
    </p>}
    </>}
  </section>
}
