import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, OctagonAlert } from 'lucide-react'

type Signal = {
  kind: 'stock' | 'sales-drop' | 'ad-no-sales'
  level: 'critical' | 'warning'
  productId: number
  sku: string
  productName: string
  storeName: string
  text: string
  isNew: boolean
}

type Summary = { asOf: string | null; quiet: boolean; signals: Signal[] }

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

const asOfLabel = (iso: string) => {
  const [year, month, day] = iso.split('-')
  return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`
}

const KINDS: Record<Signal['kind'], string> = {
  stock: 'Остатки',
  'sales-drop': 'Продажи',
  'ad-no-sales': 'Реклама',
}

const API = '/api/v1/modules/oked34-director'

export default function Report() {
  const [summary, setSummary] = useState<Summary>()
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(API + '/summary', { signal })
    if (!response.ok) throw new Error('Ошибка загрузки')
    setSummary(await response.json() as Summary)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).catch(() => {
      if (!controller.signal.aborted) setError(true)
    })
    return () => controller.abort()
  }, [load])

  async function acknowledge() {
    setSaving(true)
    try {
      const response = await fetch(API + '/ack', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      })
      if (!response.ok) throw new Error('Ошибка сохранения')
      await load()
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }

  if (error) return <p role="alert">
    Не удалось загрузить сводку. Проверьте, что сервер запущен, и обновите страницу.
  </p>
  if (!summary) return <p className="flex items-center gap-2">
    <Loader2 className="animate-spin" size={18} /> Собираем сводку…
  </p>

  const fresh = summary.signals.filter(signal => signal.isNew).length

  return <div className="mt-8">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <p className="!mt-0 !text-base">
        {summary.asOf
          ? <>Данные на {asOfLabel(summary.asOf)} · проверено сигналов: {summary.signals.length}</>
          : <>Учебных данных нет — сводку строить не из чего.</>}
      </p>
      {fresh > 0 && <button
        className="rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        style={{ background: 'var(--accent)' }}
        onClick={acknowledge}
        disabled={saving}
      >{saving ? 'Сохраняем…' : 'Просмотрено'}</button>}
    </div>

    {summary.signals.length === 0
      ? <Quiet text="Сегодня всё спокойно: ни один товар не требует решения." />
      : summary.quiet
        ? <Quiet text="Новых сигналов нет — со времени прошлого просмотра ничего не изменилось." />
        : null}

    {summary.signals.length > 0 && <ul className="mt-6 grid gap-3">
      {summary.signals.map(signal => <Card key={signal.productId + '/' + signal.kind} signal={signal} />)}
    </ul>}
  </div>
}

function Quiet({ text }: { text: string }) {
  return <div
    className="mt-6 flex items-center gap-3 rounded-2xl border bg-white px-5 py-4 text-[15px] font-medium"
    style={{ borderColor: 'var(--line)' }}
  >
    <CheckCircle2 size={20} style={{ color: '#17964b' }} />
    {text}
  </div>
}

function Card({ signal }: { signal: Signal }) {
  const critical = signal.level === 'critical'
  const accent = critical ? '#d93a46' : '#c07a09'
  const Icon = critical ? OctagonAlert : AlertTriangle
  return <li
    className="rounded-2xl border bg-white p-5"
    style={{ borderColor: 'var(--line)', borderLeft: '4px solid ' + accent }}
  >
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Icon size={19} style={{ color: accent }} />
      <span className="text-[17px] font-semibold tracking-tight">{signal.productName}</span>
      <span className="text-sm" style={{ color: 'var(--muted)' }}>
        {signal.sku} · {signal.storeName}
      </span>
      <span
        className="ml-auto rounded-full px-2.5 py-1 text-xs font-semibold"
        style={{ background: '#ebeeff', color: 'var(--accent)' }}
      >{KINDS[signal.kind]}</span>
      {signal.isNew && <span
        className="rounded-full px-2.5 py-1 text-xs font-semibold text-white"
        style={{ background: 'var(--accent)' }}
      >новое</span>}
    </div>
    <p className="!mt-2 !text-[15px] !text-[color:#141931]">{signal.text}</p>
  </li>
}
