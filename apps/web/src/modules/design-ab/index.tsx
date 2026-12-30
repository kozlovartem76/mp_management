import { useCallback, useEffect, useState } from 'react'
import {
  ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronRight, Loader2,
  Minus, ShieldAlert, TriangleAlert,
} from 'lucide-react'
import { cardChanges, type CardChange, type CardSummary, type CardTestResult, type CardVersion } from '@mp/core'

const API = '/api/v1/modules/design-ab'

const CHANGE_NAMES: Record<CardChange, string> = {
  main_photo: 'Главное фото',
  infographic: 'Инфографика',
  photo_set: 'Галерея фото',
  video: 'Видео',
  title: 'Заголовок',
  description: 'Описание',
  attributes: 'Характеристики',
}

// Цвет вердикта несёт смысл, поэтому рядом всегда есть значок и текст:
// на одном цвете решение принимать нельзя.
const VERDICTS: Record<CardTestResult['verdict'], { label: string; color: string; tint: string }> = {
  blocked: { label: 'Не засчитано', color: '#c07a09', tint: '#fdf4e3' },
  keep: { label: 'Закрепить версию', color: '#17964b', tint: '#eaf7ef' },
  rollback: { label: 'Откатить версию', color: '#d93a46', tint: '#fdeef0' },
  mixed: { label: 'Неоднозначно', color: '#404fec', tint: '#ebeeff' },
  inconclusive: { label: 'Данных не хватает', color: '#545d78', tint: '#f1f3f8' },
}

const percent = (share: number | null) =>
  share === null ? '—' : (share * 100).toFixed(share < 0.1 ? 2 : 1).replace('.', ',') + ' %'
const rub = (kopecks: number | null) =>
  kopecks === null ? '—' : Math.round(kopecks / 100).toLocaleString('ru-RU') + ' ₽'
const count = (value: number) => value.toLocaleString('ru-RU')

const card = 'rounded-2xl border bg-white'
const line = { borderColor: 'var(--line)' }

export default function Report() {
  const [cards, setCards] = useState<CardSummary[]>()
  const [selected, setSelected] = useState<number>()
  const [error, setError] = useState(false)

  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(API + '/cards', { signal })
    if (!response.ok) throw new Error('Ошибка загрузки')
    setCards(await response.json() as CardSummary[])
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).catch(() => {
      if (!controller.signal.aborted) setError(true)
    })
    return () => controller.abort()
  }, [load])

  if (error) return <p role="alert">
    Не удалось загрузить карточки. Проверьте, что сервер запущен, и обновите страницу.
  </p>
  if (!cards) return <p className="flex items-center gap-2">
    <Loader2 className="animate-spin" size={18} /> Загружаем воронку карточек…
  </p>
  if (!cards.length) return <p>Товаров пока нет — проверять нечего.</p>

  const current = cards.find(item => item.productId === selected)

  return <div className="mt-8">
    <p className="!mt-0 !text-base">
      Площадки не делят трафик между версиями карточки, поэтому сравниваем два периода подряд:
      до и после публикации. Если в эти дни менялась цена, реклама или кончался остаток,
      результат не засчитывается — причина тогда не в оформлении.
    </p>

    <ul className="mt-6 grid gap-3">
      {cards.map(item => {
        const active = item.productId === selected
        return <li key={item.productId} className={card} style={line}>
          <button
            className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 p-5 text-left"
            aria-expanded={active}
            onClick={() => setSelected(active ? undefined : item.productId)}
          >
            <span className="text-[17px] font-semibold tracking-tight">{item.productName}</span>
            <span className="text-sm" style={{ color: 'var(--muted)' }}>
              {item.sku} · {item.storeName}
            </span>
            <span className="ml-auto text-sm" style={{ color: 'var(--muted)' }}>
              {count(item.impressions)} показов · CTR {percent(item.ctr)}
            </span>
            <ChevronRight
              size={18}
              style={{ color: 'var(--muted)', transform: active ? 'rotate(90deg)' : undefined }}
            />
          </button>
          {active && <Details product={item} onVersionAdded={() => void load()} />}
        </li>
      })}
    </ul>
    {!current && <p className="!mt-6 !text-sm" style={{ color: 'var(--muted)' }}>
      Выберите карточку, чтобы увидеть журнал версий и результат проверки.
    </p>}
  </div>
}

function Details({ product, onVersionAdded }: { product: CardSummary; onVersionAdded: () => void }) {
  const [versions, setVersions] = useState<CardVersion[]>()
  const [result, setResult] = useState<CardTestResult | null>()
  const [failed, setFailed] = useState(false)

  const load = useCallback(async (signal?: AbortSignal) => {
    const journal = await fetch(`${API}/versions?productId=${product.productId}`, { signal })
    if (!journal.ok) throw new Error('Ошибка загрузки')
    setVersions(await journal.json() as CardVersion[])
    if (product.testId === null) {
      setResult(null)
      return
    }
    const test = await fetch(`${API}/tests/${product.testId}`, { signal })
    if (!test.ok) throw new Error('Ошибка загрузки')
    setResult(await test.json() as CardTestResult)
  }, [product.productId, product.testId])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [load])

  if (failed) return <p role="alert" className="px-5 pb-5">Не удалось загрузить данные карточки.</p>
  if (!versions) return <p className="flex items-center gap-2 px-5 pb-5">
    <Loader2 className="animate-spin" size={16} /> Загружаем журнал…
  </p>

  return <div className="border-t px-5 py-5" style={line}>
    {result ? <Result result={result} /> : <p className="!mt-0 !text-[15px]">
      По этой карточке проверка ещё не заведена: сравнивать не с чем.
    </p>}

    <h3 className="mt-7 text-[15px] font-semibold tracking-tight">Журнал версий</h3>
    {versions.length ? <ul className="mt-3 grid gap-2">
      {versions.map(version => <li key={version.id} className="text-[15px]">
        <span className="font-semibold">v{version.versionNo}</span>
        <span style={{ color: 'var(--muted)' }}> · {version.publishedOn} · {version.author}</span>
        <div>{version.hypothesis}</div>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {version.changes.map(change => <span
            key={change}
            className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
            style={{ background: '#ebeeff', color: 'var(--accent)' }}
          >{CHANGE_NAMES[change]}</span>)}
        </div>
      </li>)}
    </ul> : <p className="!mt-2 !text-[15px]">Изменений ещё не отмечали.</p>}

    <AddVersion productId={product.productId} onAdded={() => { onVersionAdded(); void load() }} />
  </div>
}

function Result({ result }: { result: CardTestResult }) {
  const verdict = VERDICTS[result.verdict]
  const Icon = result.verdict === 'keep' ? CheckCircle2
    : result.verdict === 'blocked' ? ShieldAlert : TriangleAlert

  return <section>
    <div className="rounded-2xl p-5" style={{ background: verdict.tint }}>
      <div className="flex items-center gap-2 text-[15px] font-semibold" style={{ color: verdict.color }}>
        <Icon size={19} /> {verdict.label}
      </div>
      <p className="!mt-2 !text-[15px] !text-[color:#141931]">{result.summary}</p>
      <p className="!mt-2 !text-[15px] !text-[color:#141931]"><strong>Дальше:</strong> {result.nextStep}</p>
    </div>

    {result.guardrails.length > 0 && <ul className="mt-4 grid gap-2">
      {result.guardrails.map(item => <li
        key={item.code}
        className="flex gap-2 text-[15px]"
        style={{ color: 'var(--muted)' }}
      ><TriangleAlert size={17} className="shrink-0 mt-0.5" style={{ color: '#c07a09' }} />{item.text}</li>)}
    </ul>}

    <div className="mt-5 overflow-x-auto">
      <table className="w-full border-collapse text-[15px]">
        <caption className="sr-only">Сравнение воронки до и после публикации</caption>
        <thead>
          <tr style={{ color: 'var(--muted)' }}>
            <th scope="col" className="py-2 pr-3 text-left font-medium">Шаг воронки</th>
            <th scope="col" className="py-2 px-3 text-right font-medium">
              До<br/><span className="text-xs">{result.before.from} — {result.before.to}</span>
            </th>
            <th scope="col" className="py-2 px-3 text-right font-medium">
              После<br/><span className="text-xs">{result.after.from} — {result.after.to}</span>
            </th>
            <th scope="col" className="py-2 pl-3 text-right font-medium">Разница</th>
          </tr>
        </thead>
        <tbody>
          {result.metrics.map(metric => <tr key={metric.key} className="border-t" style={line}>
            <th scope="row" className="py-3 pr-3 text-left font-semibold">
              {metric.name}
              <div className="text-xs font-normal" style={{ color: 'var(--muted)' }}>{metric.hint}</div>
            </th>
            <td className="py-3 px-3 text-right tabular-nums">{percent(metric.before)}</td>
            <td className="py-3 px-3 text-right tabular-nums">{percent(metric.after)}</td>
            <td className="py-3 pl-3 text-right"><Delta metric={metric} /></td>
          </tr>)}
          <tr className="border-t" style={line}>
            <th scope="row" className="py-3 pr-3 text-left font-semibold">
              Выручка на 1000 показов
              <div className="text-xs font-normal" style={{ color: 'var(--muted)' }}>
                Денежный итог: сводит показы и конверсию вместе
              </div>
            </th>
            <td className="py-3 px-3 text-right tabular-nums">{rub(result.revenuePerMilleBefore)}</td>
            <td className="py-3 px-3 text-right tabular-nums">{rub(result.revenuePerMilleAfter)}</td>
            <td className="py-3 pl-3 text-right text-sm" style={{ color: 'var(--muted)' }}>
              без оценки значимости
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p className="!mt-3 !text-sm" style={{ color: 'var(--muted)' }}>
      Показов: {count(result.before.impressions)} против {count(result.after.impressions)} ·
      заказов: {result.before.unitsSold} против {result.after.unitsSold} ·
      реклама: {rub(result.before.adSpendKopecks)} против {rub(result.after.adSpendKopecks)}
    </p>
  </section>
}

function Delta({ metric }: { metric: CardTestResult['metrics'][number] }) {
  if (metric.relative === null || metric.diff === null) {
    return <span style={{ color: 'var(--muted)' }}>нет данных</span>
  }
  const up = metric.diff > 0
  const color = !metric.significant ? 'var(--muted)' : up ? '#17964b' : '#d93a46'
  const Icon = metric.diff === 0 ? Minus : up ? ArrowUpRight : ArrowDownRight
  return <span className="inline-flex flex-col items-end">
    <span className="inline-flex items-center gap-1 font-semibold tabular-nums" style={{ color }}>
      <Icon size={16} />
      {(up ? '+' : '−') + Math.abs(metric.relative * 100).toFixed(1).replace('.', ',')} %
    </span>
    <span className="text-xs" style={{ color: 'var(--muted)' }}>
      {metric.significant ? 'значимо' : 'в пределах шума'}
    </span>
  </span>
}

function AddVersion({ productId, onAdded }: { productId: number; onAdded: () => void }) {
  const [open, setOpen] = useState(false)
  const [hypothesis, setHypothesis] = useState('')
  const [author, setAuthor] = useState('')
  const [publishedOn, setPublishedOn] = useState('')
  const [changes, setChanges] = useState<CardChange[]>([])
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')

  function toggle(change: CardChange) {
    setChanges(current => current.includes(change)
      ? current.filter(item => item !== change)
      : [...current, change])
  }

  async function submit() {
    setPending(true)
    setMessage('')
    try {
      const response = await fetch(API + '/versions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, publishedOn, hypothesis, author, changes }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { message?: string }
        setMessage(body.message ?? 'Не удалось сохранить изменение.')
        return
      }
      setHypothesis('')
      setChanges([])
      setPublishedOn('')
      setOpen(false)
      onAdded()
    } catch {
      setMessage('Не удалось сохранить изменение. Проверьте соединение.')
    } finally {
      setPending(false)
    }
  }

  const ready = hypothesis.trim() && author.trim() && publishedOn && changes.length > 0

  if (!open) return <button
    className="mt-5 rounded-xl px-4 py-2 text-sm font-semibold text-white"
    style={{ background: 'var(--accent)' }}
    onClick={() => setOpen(true)}
  >Отметить изменение карточки</button>

  return <form
    className="mt-5 grid gap-3"
    onSubmit={event => { event.preventDefault(); if (ready && !pending) void submit() }}
  >
    <label className="grid gap-1 text-sm font-semibold">Что проверяем
      <input
        className="rounded-xl border px-3 py-2 text-[15px] font-normal" style={line}
        value={hypothesis} onChange={event => setHypothesis(event.target.value)}
        maxLength={200} required placeholder="Например: светлый фон сделает обложку понятнее"
      />
    </label>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm font-semibold">Дата публикации
        <input
          type="date" className="rounded-xl border px-3 py-2 text-[15px] font-normal" style={line}
          value={publishedOn} onChange={event => setPublishedOn(event.target.value)} required
        />
      </label>
      <label className="grid gap-1 text-sm font-semibold">Автор
        <input
          className="rounded-xl border px-3 py-2 text-[15px] font-normal" style={line}
          value={author} onChange={event => setAuthor(event.target.value)} maxLength={40} required
        />
      </label>
    </div>
    <fieldset className="grid gap-2">
      <legend className="text-sm font-semibold">Что изменили</legend>
      <div className="flex flex-wrap gap-2">
        {cardChanges.map(change => {
          const picked = changes.includes(change)
          return <button
            key={change} type="button" aria-pressed={picked}
            className="rounded-full border px-3 py-1 text-sm font-medium"
            style={picked
              ? { background: 'var(--accent)', borderColor: 'var(--accent)', color: '#fff' }
              : line}
            onClick={() => toggle(change)}
          >{CHANGE_NAMES[change]}</button>
        })}
      </div>
    </fieldset>
    {message && <p role="alert" className="!mt-0 !text-[15px]" style={{ color: '#d93a46' }}>{message}</p>}
    <div className="flex gap-2">
      <button
        type="submit" disabled={!ready || pending}
        className="rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        style={{ background: 'var(--accent)' }}
      >{pending ? 'Сохраняем…' : 'Сохранить'}</button>
      <button
        type="button" className="rounded-xl border px-4 py-2 text-sm font-semibold" style={line}
        onClick={() => { setOpen(false); setMessage('') }}
      >Отмена</button>
    </div>
  </form>
}
