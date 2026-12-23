import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowUpRight, Check, ChevronDown, ChevronUp, CircleCheck,
  Copy, KeyRound, LockKeyhole, RefreshCw, ShieldCheck, Trash2,
} from 'lucide-react'
import { providers, type IntegrationStatus, type Provider } from '@mp/core'
import './integrations.css'

const services = {
  wb: {
    name: 'Wildberries', mark: 'WB', description: 'Доступ к API магазина',
    label: 'Персональный токен WB', placeholder: 'Вставьте токен WB',
    link: 'https://seller.wildberries.ru/', linkTitle: 'Открыть WB Partners',
    help: 'В разделе «Интеграции по API» выберите ручную интеграцию и создайте персональный токен только для чтения.',
    check: 'Проверяем доступ к общему API без чтения отчётов. Права на отдельные разделы могут отличаться.',
  },
  justgenit: {
    name: 'JustGenIt', mark: 'JG', description: 'Доступ к моделям ИИ',
    label: 'API-ключ JustGenIt', placeholder: 'sk-…',
    link: 'https://justgenit.com/panel/token', linkTitle: 'Создать ключ',
    help: 'Создайте отдельный учебный ключ в JustGenIt и задайте небольшой лимит расходов.',
    check: 'Запрашиваем список моделей без генерации текста. Баланс и оплату запросов эта проверка не подтверждает.',
  },
}

const apiPath = '/api/v1/integrations/'
function call(path: string, method: 'DELETE'): Promise<void>
function call(path: string, method: 'GET', key: undefined, signal: AbortSignal): Promise<IntegrationStatus[]>
function call(path: string, method: 'POST', key?: string): Promise<IntegrationStatus>
async function call(path: string, method: string, key?: string, signal?: AbortSignal) {
  const response = await fetch(apiPath + path, {
    method, signal, cache: 'no-store', redirect: 'error',
    headers: { 'X-MP-Client': 'profile', 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify({ key }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.message || 'Не удалось выполнить запрос. Повторите попытку.')
  }
  return response.status === 204 ? undefined : response.json()
}
const message = (error: unknown) => error instanceof Error && !(error instanceof TypeError)
  ? error.message : 'Нет связи с приложением. Проверьте, запущен ли сервер.'

function KeyPanel({ provider, initial }: { provider: Provider; initial?: IntegrationStatus }) {
  const service = services[provider]
  const [status, setStatus] = useState(initial)
  const [view, setView] = useState<'closed' | 'edit' | 'remove'>('closed')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const connected = status && !status.issue
  const badge = !status ? 'Не подключено' : status.issue ? 'Ошибка проверки' : 'Подключено'

  function show(next: typeof view) {
    setError('')
    setNotice('')
    setView(next)
  }

  async function act(action: 'save' | 'check' | 'remove') {
    if (busy) return
    const secret = field.current?.value.trim()
    if (action === 'save' && !secret) return setError('Вставьте ключ перед проверкой.')
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (action === 'remove') {
        await call(provider, 'DELETE')
        setStatus(undefined)
        setNotice('Ключ удалён из приложения.')
      } else {
        const result = await call(provider + (action === 'check' ? '/check' : ''), 'POST', secret)
        setStatus(result)
        if (!result.issue) setNotice(action === 'save' ? 'Проверка пройдена. Ключ сохранён.' : 'Доступ подтверждён.')
      }
      setView('closed')
    } catch (reason) {
      setError(message(reason) + (action === 'save' && status ? ' Прежний ключ сохранён.' : ''))
    } finally {
      if (field.current) field.current.value = ''
      setBusy(false)
    }
  }

  return <section className="integration-card" aria-label={service.name}>
    <div className="service-line">
      <span className={'service-logo ' + provider} aria-hidden="true">{service.mark}</span>
      <div className="service-name">
        <h2>{service.name}</h2>
        <p>{service.description}</p>
      </div>
      <span className={'service-status ' + (connected ? 'ok' : status ? 'bad' : '')}>
        {connected && <CircleCheck size={15}/>}{badge}
      </span>
      {view === 'closed' && (status ?
        <button className="integration-btn" disabled={busy} onClick={() => act('check')}>
          <RefreshCw size={15}/>{busy ? 'Проверяем…' : 'Проверить'}
        </button> :
        <button className="integration-btn" onClick={() => show('edit')}>Подключить</button>)}
    </div>
    {view === 'edit' && <form className="service-body" autoComplete="off"
      onSubmit={event => { event.preventDefault(); void act('save') }}>
      <p>{service.help} <a href={service.link} target="_blank" rel="noreferrer">{service.linkTitle} <ArrowUpRight size={14}/></a></p>
      <label htmlFor={provider + '-secret'}>{service.label}</label>
      <input id={provider + '-secret'} ref={field} autoFocus autoComplete="new-password" spellCheck={false}
        required type="password" maxLength={3500} placeholder={service.placeholder} disabled={busy}/>
      <p className="service-hint">{service.check}</p>
      <div className="service-actions">
        <button type="submit" className="integration-btn solid" disabled={busy}>
          <ShieldCheck size={17}/>{busy ? 'Проверяем…' : 'Проверить и сохранить'}
        </button>
        <button type="button" disabled={busy} onClick={() => show('closed')}>Отмена</button>
      </div>
    </form>}
    {view === 'remove' && <div className="service-body">
      <p>Удалить ключ {service.name} из приложения? В самом сервисе он останется действующим.</p>
      <div className="service-actions">
        <button className="integration-btn remove" disabled={busy} onClick={() => act('remove')}>Удалить ключ</button>
        <button disabled={busy} onClick={() => show('closed')}>Отмена</button>
      </div>
    </div>}
    {view === 'closed' && status && <div className="service-manage">
      <span>Проверка · {new Date(status.checkedAt).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}</span>
      <button disabled={busy} onClick={() => show('edit')}><KeyRound size={15}/>Заменить</button>
      <button disabled={busy} onClick={() => show('remove')}><Trash2 size={15}/>Отключить</button>
    </div>}
    <div aria-live="polite">
      {notice && <p className="service-notice">{notice}</p>}
      {(error || (view === 'closed' && status?.issue)) && <p role="alert">{error || status?.issue}</p>}
    </div>
  </section>
}

const mcp = 'https://app.seller-alert.com/mcp'
const prompt = `Подключи к моему локальному Codex MCP SellerAlert. Проверь, есть ли уже сервер ${mcp}. Если его нет, выполни codex mcp add seller-alert --url ${mcp}. Если требуется вход, помоги открыть авторизацию в браузере. Я сам подтвержу доступ. Не запрашивай ключи и пароли. После входа покажи только список доступных кабинетов и маркетплейсы. Ничего не изменяй.`

function CopyValue({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle')
  useEffect(() => {
    if (state !== 'copied') return
    const reset = setTimeout(() => setState('idle'), 2500)
    return () => clearTimeout(reset)
  }, [state])
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setState('copied')
    } catch { setState('manual') }
  }
  return <>
    <button className="inline-copy" onClick={copy}>
      {state === 'copied' ? <Check size={15}/> : <Copy size={15}/>}
      {state === 'copied' ? 'Скопировано' : label}
    </button>
    {state === 'manual' && <textarea readOnly aria-label={label} onFocus={e => e.target.select()} value={value}/>}
  </>
}

function SellerAlert() {
  const [expanded, setExpanded] = useState(false)
  return <section className="integration-card" aria-label="SellerAlert">
    <div className="service-line">
      <span className="service-logo seller" aria-hidden="true">s<span>:</span>a</span>
      <div className="service-name"><h2>SellerAlert</h2><p>Данные магазина в Codex</p></div>
      <span className="service-status mcp">MCP</span>
      <button className="integration-btn" aria-expanded={expanded} aria-controls="mcp-guide" onClick={() => setExpanded(!expanded)}>
        Инструкция {expanded ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}
      </button>
    </div>
    <div className="service-body" id="mcp-guide" hidden={!expanded}>
      <p>Подключение настраивается в Codex. Достаточно войти в SellerAlert через браузер. Ключи WB и JustGenIt для этого не нужны.</p>
      <CopyValue label="Скопировать промпт для Codex" value={prompt}/>
      <h3>Как подключить вручную</h3>
      <ol>
        <li>Войдите в <a href="https://app.seller-alert.com/assistant" target="_blank" rel="noreferrer">SellerAlert <ArrowUpRight size={14}/></a> и убедитесь, что видите свой магазин.</li>
        <li>В настройках Codex откройте «MCP-серверы» и добавьте сервер <b>seller-alert</b>. Выберите <b>Streamable HTTP</b> и укажите адрес.
          <div className="mcp-value"><code>{mcp}</code><CopyValue value={mcp} label="Копировать адрес"/></div>
        </li>
        <li>Сохраните сервер. В браузере проверьте аккаунт и подтвердите доступ. Если окно входа не открылось, выполните в терминале <code>codex mcp login seller-alert</code>.</li>
        <li>Откройте новый чат Codex и попросите «Покажи через SellerAlert список моих магазинов. Ничего не меняй». Сверьте названия с кабинетом.</li>
      </ol>
    </div>
  </section>
}

export function Integrations({ profile }: { profile: () => void }) {
  const [statuses, setStatuses] = useState<IntegrationStatus[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    call('', 'GET', undefined, controller.signal).then(setStatuses)
      .catch(e => { if (!controller.signal.aborted) setError(message(e)) })
    return () => controller.abort()
  }, [])
  return <article className="integrations">
    <button className="back" onClick={profile}><ArrowLeft size={17}/> Профиль</button>
    <h1>Интеграции</h1>
    <p className="integration-lead">Подключите сервисы к локальному профилю на этом компьютере.</p>
    {error && <p role="alert">{error} <button onClick={() => location.reload()}>Повторить</button></p>}
    {!statuses && !error && <p role="status">Проверяем настройки…</p>}
    {statuses && providers.map(provider => <KeyPanel key={provider} provider={provider}
      initial={statuses.find(status => status.provider === provider)}/>)}
    <SellerAlert/>
    <div className="integration-foot"><LockKeyhole size={16}/>
      <span>Ключи зашифрованы. В этой копии один общий демо-профиль. Подключайте ключи только на личном компьютере.</span>
    </div>
  </article>
}
