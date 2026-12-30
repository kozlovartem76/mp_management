import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  BellRing, CalendarClock, Check, CircleAlert, Plus, RotateCcw, Trash2, TriangleAlert, Wallet, X,
} from 'lucide-react'
import type { PaymentCalendar, PlannedPayment, ReportItem } from '@mp/core'
import { dayLabel, dueLabel, money } from './format'

const path = '/api/v1/modules/finance-reports'

// Сервер требует Content-Type: application/json на любом не-GET запросе,
// а Fastify отвергает пустое тело при таком заголовке — поэтому даже DELETE идёт с «{}».
async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path + url, {
    method, cache: 'no-store', redirect: 'error',
    headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.message || 'Не удалось выполнить запрос. Повторите попытку.')
  }
  return response.status === 204 ? (undefined as T) : response.json()
}

const groups = [
  { key: 'overdue', title: 'Просрочено', tone: 'bad' },
  { key: 'today', title: 'Платить сегодня', tone: 'warn' },
  { key: 'week', title: 'Ближайшие семь дней', tone: 'soon' },
  { key: 'later', title: 'Дальше', tone: 'calm' },
] as const

const empty = {
  counterparty: '', itemCode: 'supplier_payment', direction: 'out' as 'in' | 'out',
  dueOn: '', amount: '', note: '',
}

export default function Calendar() {
  const [data, setData] = useState<PaymentCalendar>()
  const [items, setItems] = useState<ReportItem[]>([])
  const [error, setError] = useState('')
  const [pending, setPending] = useState(true)
  const [busy, setBusy] = useState(0)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(empty)
  const [formError, setFormError] = useState('')

  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const calendar = await call<PaymentCalendar>('/calendar')
      if (signal?.aborted) return
      setData(calendar)
      setError('')
    } catch (failure) {
      if (signal?.aborted) return
      setError(failure instanceof Error ? failure.message : 'Нет связи с сервером.')
    } finally {
      if (!signal?.aborted) setPending(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void reload(controller.signal)
    call<ReportItem[]>('/items')
      .then(list => { if (!controller.signal.aborted) setItems(list) })
      .catch(() => {})
    return () => controller.abort()
  }, [reload])

  async function act(id: number, run: () => Promise<unknown>) {
    setBusy(id)
    setError('')
    try {
      await run()
      await reload()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось изменить платёж.')
    } finally { setBusy(0) }
  }

  const pay = (payment: PlannedPayment) =>
    act(payment.id, () => call(`/payments/${payment.id}`, 'PATCH', { status: 'paid' }))
  const restore = (payment: PlannedPayment) =>
    act(payment.id, () => call(`/payments/${payment.id}`, 'PATCH', { status: 'planned' }))
  const move = (id: number, dueOn: string) =>
    act(id, () => call(`/payments/${id}`, 'PATCH', { dueOn }))
  const remove = (payment: PlannedPayment) => {
    if (!confirm(`Удалить платёж «${payment.counterparty}» на ${money(payment.amountKopecks)}?`)) return
    return act(payment.id, () => call(`/payments/${payment.id}`, 'DELETE'))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const rubles = Number(form.amount.replace(',', '.').replace(/\s/g, ''))
    if (!form.counterparty.trim()) return setFormError('Укажите, кому платим.')
    if (!form.dueOn) return setFormError('Укажите дату платежа.')
    if (!Number.isFinite(rubles) || rubles <= 0) return setFormError('Сумма должна быть больше нуля.')
    setFormError('')
    setBusy(-1)
    try {
      await call('/payments', 'POST', {
        counterparty: form.counterparty.trim(),
        itemCode: form.itemCode,
        direction: form.direction,
        dueOn: form.dueOn,
        amountKopecks: Math.round(rubles * 100),
        ...(form.note.trim() ? { note: form.note.trim() } : {}),
      })
      setForm(empty)
      setAdding(false)
      await reload()
    } catch (failure) {
      setFormError(failure instanceof Error ? failure.message : 'Не удалось добавить платёж.')
    } finally { setBusy(0) }
  }

  if (pending) return <p className="report-pending">Считаем календарь…</p>
  if (!data) return <p role="alert" className="report-error">{error || 'Календарь недоступен.'}</p>

  const { asOf, balanceKopecks, safetyKopecks, gap, nextPayment, reminders, days } = data
  const overdueTotal = reminders.overdue.reduce((sum, item) => sum + item.amountKopecks, 0)
  const choices = items.filter(item =>
    form.direction === 'in' ? item.kind === 'income' : item.kind === 'expense')

  const Row = ({ payment }: { payment: PlannedPayment }) => <li>
    <div className="payment-main">
      <strong>{payment.counterparty}</strong>
      <span>{payment.itemName} · {dayLabel(payment.dueOn)} · {dueLabel(payment.daysLeft)}
        {payment.note ? ' · ' + payment.note : ''}</span>
    </div>
    <span className={'payment-sum' + (payment.direction === 'in' ? ' income' : '')}>
      {payment.direction === 'in' ? '+' : '−'}{money(payment.amountKopecks)}
    </span>
    <div className="payment-actions">
      <button type="button" disabled={!!busy} onClick={() => void pay(payment)}
        title="Отметить оплаченным">
        <Check size={16} /> Оплачено
      </button>
      <button type="button" className="icon" disabled={!!busy} onClick={() => void remove(payment)}
        aria-label={'Удалить платёж ' + payment.counterparty} title="Удалить">
        <Trash2 size={16} />
      </button>
    </div>
  </li>

  return <section className="pay-calendar">
    <div className="pay-cards">
      <div>
        <span><Wallet size={15} /> Денег на {dayLabel(asOf)}</span>
        <strong className={balanceKopecks < safetyKopecks ? 'negative' : undefined}>
          {money(balanceKopecks)}
        </strong>
        <small>Подушка безопасности {money(safetyKopecks)}</small>
      </div>
      <div>
        <span><CalendarClock size={15} /> Ближайший платёж</span>
        <strong>{nextPayment ? money(nextPayment.amountKopecks) : '—'}</strong>
        <small>{nextPayment
          ? `${nextPayment.counterparty} · ${dayLabel(nextPayment.dueOn)} · ${dueLabel(nextPayment.daysLeft)}`
          : 'Плановых платежей нет'}</small>
      </div>
      <div>
        <span><BellRing size={15} /> Просрочено</span>
        <strong className={overdueTotal ? 'negative' : undefined}>
          {overdueTotal ? money(overdueTotal) : '—'}
        </strong>
        <small>{reminders.overdue.length
          ? `Платежей: ${reminders.overdue.length}. Деньги нужны сегодня`
          : 'Просроченных платежей нет'}</small>
      </div>
    </div>

    {gap && <div className="pay-gap" role="alert">
      <CircleAlert size={20} />
      <div>
        <strong>Кассовый разрыв {dayLabel(gap.day)}</strong>
        <p>Не хватит {money(gap.shortfallKopecks)} — глубже всего минус {dayLabel(gap.deepestDay)}.</p>
        <p>{gap.advice}</p>
        {gap.movePaymentId && gap.moveToDay && <button type="button" disabled={!!busy}
          onClick={() => void move(gap.movePaymentId!, gap.moveToDay!)}>
          Перенести на {dayLabel(gap.moveToDay)}
        </button>}
      </div>
    </div>}

    {!!data.warnings.length && <div className="report-warnings">
      <TriangleAlert size={18} />
      <ul>{data.warnings.map(text => <li key={text}>{text}</li>)}</ul>
    </div>}
    {error && <p role="alert" className="report-error">{error}</p>}

    <div className="pay-reminders">
      {groups.map(group => {
        const list = reminders[group.key]
        if (!list.length) return null
        return <div key={group.key} className={'pay-group ' + group.tone}>
          <h3>{group.title}<span>{list.length}</span></h3>
          <ul>{list.map(payment => <Row key={payment.id} payment={payment} />)}</ul>
        </div>
      })}
    </div>

    <div className="pay-add">
      {adding ? <form onSubmit={submit}>
        <div className="pay-form">
          <label>Кому платим
            <input value={form.counterparty} maxLength={80} autoFocus
              placeholder="ООО «Поставщик»"
              onChange={event => setForm({ ...form, counterparty: event.target.value })} />
          </label>
          <label>Направление
            <select value={form.direction} onChange={event => setForm({
              ...form, direction: event.target.value as 'in' | 'out',
              itemCode: event.target.value === 'in' ? 'mp_payout' : 'supplier_payment',
            })}>
              <option value="out">Платим мы</option>
              <option value="in">Платят нам</option>
            </select>
          </label>
          <label>Статья
            <select value={form.itemCode}
              onChange={event => setForm({ ...form, itemCode: event.target.value })}>
              {choices.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
            </select>
          </label>
          <label>Дата
            <input type="date" value={form.dueOn}
              onChange={event => setForm({ ...form, dueOn: event.target.value })} />
          </label>
          <label>Сумма, ₽
            <input inputMode="decimal" value={form.amount} placeholder="18 000"
              onChange={event => setForm({ ...form, amount: event.target.value })} />
          </label>
          <label>Комментарий
            <input value={form.note} maxLength={200} placeholder="За что платим"
              onChange={event => setForm({ ...form, note: event.target.value })} />
          </label>
        </div>
        {formError && <p role="alert" className="report-error">{formError}</p>}
        <div className="pay-form-actions">
          <button type="submit" className="solid" disabled={busy === -1}>
            {busy === -1 ? 'Добавляем…' : 'Добавить платёж'}
          </button>
          <button type="button" onClick={() => { setAdding(false); setFormError('') }}>
            <X size={16} /> Отмена
          </button>
        </div>
      </form> : <button type="button" className="solid" onClick={() => setAdding(true)}>
        <Plus size={17} /> Добавить платёж
      </button>}
    </div>

    <div className="report-scroll">
      <table className="report">
        <thead>
          <tr>
            <th scope="col">Дата</th>
            <th scope="col">Поступления</th>
            <th scope="col">Платежи</th>
            <th scope="col" className="total">Остаток на конец дня</th>
          </tr>
        </thead>
        <tbody>
          {days.map(entry => <tr key={entry.day}
            className={entry.gap ? 'gap-row' : entry.low ? 'low-row' : undefined}>
            <th scope="row">
              <strong>{dayLabel(entry.day)}</strong>
              <span>{entry.payments.map(payment => payment.counterparty).join(', ')}</span>
            </th>
            <td>{entry.inKopecks ? '+' + money(entry.inKopecks) : '—'}</td>
            <td>{entry.outKopecks ? '−' + money(entry.outKopecks) : '—'}</td>
            <td className={'total' + (entry.balanceKopecks < 0 ? ' negative' : '')}>
              {money(entry.balanceKopecks)}
              {entry.gap && <em> разрыв</em>}
              {entry.low && <em> ниже подушки</em>}
            </td>
          </tr>)}
          {!days.length && <tr><td colSpan={4}>Плановых платежей нет.</td></tr>}
        </tbody>
      </table>
    </div>

    {!!data.paid.length && <div className="pay-group done">
      <h3>Оплачено<span>{data.paid.length}</span></h3>
      <ul>{data.paid.map(payment => <li key={payment.id}>
        <div className="payment-main">
          <strong>{payment.counterparty}</strong>
          <span>{payment.itemName} · оплачен {dayLabel(payment.paidOn ?? payment.dueOn)}</span>
        </div>
        <span className="payment-sum">−{money(payment.amountKopecks)}</span>
        <div className="payment-actions">
          <button type="button" disabled={!!busy} onClick={() => void restore(payment)}
            title="Вернуть в план и удалить созданное движение денег">
            <RotateCcw size={16} /> Вернуть в план
          </button>
        </div>
      </li>)}</ul>
    </div>}

    <p className="report-note">
      «Сегодня» для календаря — {dayLabel(asOf)}: это последний день, когда в данных
      двигались деньги. Просроченные платежи учтены в первом дне прогноза — эти деньги
      нужны всё равно. Отметка «Оплачено» создаёт движение денег, и оно появляется в ДДС;
      возврат в план это движение удаляет.
    </p>
  </section>
}
