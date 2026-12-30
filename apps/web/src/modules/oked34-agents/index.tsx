import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Loader2, Play, ShieldAlert, Wallet } from 'lucide-react'

type AgentId = 'fin-director' | 'morning-director' | 'ad-auditor'

type Agent = {
  id: AgentId
  name: string
  role: string
  duty: string
  level: number
  reportsTo: AgentId | null
  accent: string
}

type Rule = { id: string; from: AgentId; to: AgentId; when: string; reason: string }

type Finding = {
  level: 'critical' | 'warning'
  productId: number | null
  title: string
  detail: string
  advice?: string
  riskKopecks?: number
}

type AgentNode = {
  agentId: AgentId
  status: 'done' | 'idle'
  calledBy: string[]
  summary: string
  findings: Finding[]
}

type Call = {
  ruleId: string
  from: AgentId
  to: AgentId
  fired: boolean
  note: string
  subjects: string[]
}

type RunResult = {
  asOf: string | null
  calls: Call[]
  nodes: AgentNode[]
  totals: { wastedKopecks: number; lostRevenueKopecks: number; riskKopecks: number }
  verdict: string
}

const API = '/api/v1/modules/oked34-agents'

// Раскладка графа. Узлы в одну колонку, поэтому связь «через уровень» (R3)
// уходит дугой вправо и сразу читается как отдельный путь.
const WIDTH = 860
const NODE_W = 300
const NODE_H = 84
const STEP = 160
const CX = 400
const LEFT = CX - NODE_W / 2
const RIGHT = CX + NODE_W / 2
const top = (level: number) => 20 + level * STEP
const middle = (level: number) => top(level) + NODE_H / 2

const rubles = (kopecks: number) => Math.round(kopecks / 100).toLocaleString('ru-RU')

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']

const asOfLabel = (iso: string) => {
  const [year, month, day] = iso.split('-')
  return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`
}

export default function Headquarters() {
  const [agents, setAgents] = useState<Agent[]>()
  const [rules, setRules] = useState<Rule[]>([])
  const [result, setResult] = useState<RunResult>()
  const [error, setError] = useState(false)
  const [running, setRunning] = useState(false)
  const [reached, setReached] = useState<AgentId[]>([])
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])

  useEffect(() => {
    const controller = new AbortController()
    fetch(API + '/agents', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Ошибка загрузки')
        return response.json() as Promise<{ agents: Agent[]; rules: Rule[] }>
      })
      .then(data => { setAgents(data.agents); setRules(data.rules) })
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [])

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  // Обход проигрывается по шагам: видно, в каком порядке агенты поднимают друг друга.
  const play = useCallback((data: RunResult) => {
    const order: AgentId[] = ['fin-director', 'morning-director', 'ad-auditor']
    const worked = order.filter(id =>
      data.nodes.find(node => node.agentId === id)?.status === 'done')
    timers.current.forEach(clearTimeout)
    timers.current = []
    setReached([])
    worked.forEach((id, index) => {
      timers.current.push(setTimeout(() => {
        setReached(current => [...current, id])
        if (index === worked.length - 1) setRunning(false)
      }, 450 * (index + 1)))
    })
    if (!worked.length) setRunning(false)
  }, [])

  async function start() {
    setRunning(true)
    setError(false)
    try {
      const response = await fetch(API + '/run', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      })
      if (!response.ok) throw new Error('Ошибка обхода')
      const data = await response.json() as RunResult
      setResult(data)
      play(data)
    } catch {
      setError(true)
      setRunning(false)
    }
  }

  if (error && !agents) return <p role="alert">
    Не удалось загрузить штаб. Проверьте, что сервер запущен, и обновите страницу.
  </p>
  if (!agents) return <p className="flex items-center gap-2">
    <Loader2 className="animate-spin" size={18} /> Поднимаем штаб…
  </p>

  const callOf = (ruleId: string) => result?.calls.find(item => item.ruleId === ruleId)
  const nodeOf = (id: AgentId) => result?.nodes.find(item => item.agentId === id)
  const isLit = (id: AgentId) => reached.includes(id)
  const linkLit = (rule: Rule) => Boolean(callOf(rule.id)?.fired) && isLit(rule.to)

  return <div className="mt-8">
    <style>{`
      @keyframes hqDash { to { stroke-dashoffset: -32; } }
      @keyframes hqPulse { 0% { opacity: .55; transform: scale(1); }
        70% { opacity: 0; transform: scale(1.06); } 100% { opacity: 0; transform: scale(1.06); } }
      .hq-flow { animation: hqDash 1s linear infinite; }
      .hq-pulse { animation: hqPulse 1.8s ease-out infinite; transform-origin: center; }
      .hq-node { transition: opacity .35s ease; }
    `}</style>

    <div className="flex flex-wrap items-center justify-between gap-4">
      <p className="!mt-0 !text-base">
        {result?.asOf
          ? <>Обход по данным на {asOfLabel(result.asOf)} · агентов в штабе: {agents.length}</>
          : <>Три агента и {rules.length} регламента. Запустите обход, чтобы увидеть, кто кого поднимет.</>}
      </p>
      <button
        className="flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        style={{ background: 'var(--accent)' }}
        onClick={start}
        disabled={running}
      >
        {running
          ? <><Loader2 className="animate-spin" size={16} /> Обход идёт…</>
          : <><Play size={16} /> {result ? 'Запустить снова' : 'Запустить обход'}</>}
      </button>
    </div>

    {error && <p role="alert" className="!mt-4">Обход не удался. Попробуйте ещё раз.</p>}

    {result && <Verdict result={result} />}

    <Graph agents={agents} rules={rules} callOf={callOf} nodeOf={nodeOf}
      isLit={isLit} linkLit={linkLit} hasRun={Boolean(result)} />

    <Section title="Регламенты">
      <ul className="grid gap-3">
        {rules.map(rule => {
          const fired = callOf(rule.id)
          const from = agents.find(agent => agent.id === rule.from)
          const to = agents.find(agent => agent.id === rule.to)
          return <li key={rule.id} className="rounded-2xl border bg-white p-5"
            style={{ borderColor: 'var(--line)' }}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-[15px] font-semibold">
              <span className="rounded-lg px-2 py-0.5 text-xs font-bold"
                style={{ background: '#ebeeff', color: 'var(--accent)' }}>{rule.id}</span>
              <span>{from?.name}</span>
              <ArrowRight size={15} style={{ color: 'var(--muted)' }} />
              <span>{to?.name}</span>
              {fired && <span className="ml-auto rounded-full px-2.5 py-1 text-xs font-semibold"
                style={fired.fired
                  ? { background: '#e6f5ec', color: '#17964b' }
                  : { background: '#f1f3f9', color: 'var(--muted)' }}>
                {fired.fired ? 'сработал' : 'промолчал'}
              </span>}
            </div>
            <p className="!mt-2 !text-[15px]">
              <b className="font-semibold" style={{ color: '#141931' }}>Когда:</b> {rule.when}
            </p>
            <p className="!mt-1 !text-[15px]">
              <b className="font-semibold" style={{ color: '#141931' }}>Зачем:</b> {rule.reason}
            </p>
            {fired && <p className="!mt-2 !text-[15px]"
              style={{ color: fired.fired ? '#141931' : 'var(--muted)' }}>↳ {fired.note}</p>}
          </li>
        })}
      </ul>
    </Section>

    {result && <Section title="Журнал обхода">
      <ol className="grid gap-3">
        {result.nodes.map(node => {
          const agent = agents.find(item => item.id === node.agentId)!
          return <li key={node.agentId} className="rounded-2xl border bg-white p-5"
            style={{ borderColor: 'var(--line)', borderLeft: '4px solid ' + agent.accent }}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-[17px] font-semibold tracking-tight">{agent.name}</span>
              <span className="text-sm" style={{ color: 'var(--muted)' }}>{agent.role}</span>
              <span className="ml-auto text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                {node.calledBy.length
                  ? 'поднят: ' + node.calledBy.map(id => id === 'start' ? 'запуск' : id).join(', ')
                  : 'не вызывали'}
              </span>
            </div>
            <p className="!mt-2 !text-[15px]" style={{ color: '#141931' }}>{node.summary}</p>
            {node.findings.length > 0 && <ul className="mt-3 grid gap-2">
              {node.findings.map((finding, index) => <li key={index}
                className="rounded-xl px-4 py-3"
                style={{ background: finding.level === 'critical' ? '#fdf0f1' : '#fdf7ea' }}>
                <div className="flex items-start gap-2">
                  <ShieldAlert size={16} className="mt-0.5"
                    style={{ color: finding.level === 'critical' ? '#d93a46' : '#c07a09' }} />
                  <div>
                    <div className="text-[15px] font-semibold">{finding.title}</div>
                    <div className="mt-0.5 text-[14px]" style={{ color: 'var(--muted)' }}>
                      {finding.detail}
                    </div>
                    {finding.advice && <div className="mt-1 text-[14px] font-medium"
                      style={{ color: 'var(--accent)' }}>→ {finding.advice}</div>}
                  </div>
                </div>
              </li>)}
            </ul>}
          </li>
        })}
      </ol>
    </Section>}
  </div>
}

function Verdict({ result }: { result: RunResult }) {
  return <div className="mt-6 rounded-2xl p-6 text-white"
    style={{ background: 'linear-gradient(135deg, #2b36c9, #5466fb 60%, #7a5cf0)' }}>
    <div className="flex items-center gap-2 text-sm font-semibold opacity-90">
      <Wallet size={17} /> Итог финансового директора
    </div>
    <p className="!mt-2 !text-[19px] !font-semibold !text-white">{result.verdict}</p>
    <div className="mt-4 flex flex-wrap gap-3">
      <Tile label="Реклама без отдачи" value={rubles(result.totals.wastedKopecks)} />
      <Tile label="Упущено в день" value={rubles(result.totals.lostRevenueKopecks)} />
      <Tile label="Всего под риском" value={rubles(result.totals.riskKopecks)} />
    </div>
  </div>
}

function Tile({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl px-4 py-3" style={{ background: 'rgba(255,255,255,.16)' }}>
    <div className="text-xs opacity-85">{label}</div>
    <div className="text-xl font-bold tracking-tight">{value} ₽</div>
  </div>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-10">
    <h2 className="mb-4 text-xl font-bold tracking-tight">{title}</h2>
    {children}
  </section>
}

function Graph({ agents, rules, callOf, nodeOf, isLit, linkLit, hasRun }: {
  agents: Agent[]
  rules: Rule[]
  callOf: (ruleId: string) => Call | undefined
  nodeOf: (id: AgentId) => AgentNode | undefined
  isLit: (id: AgentId) => boolean
  linkLit: (rule: Rule) => boolean
  hasRun: boolean
}) {
  const levels = Math.max(...agents.map(agent => agent.level)) + 1
  const height = top(levels - 1) + NODE_H + 24

  return <section className="mt-6 rounded-2xl border bg-white p-4"
    style={{ borderColor: 'var(--line)' }}>
    <svg viewBox={`0 0 ${WIDTH} ${height}`} width="100%" height="auto"
      role="img" aria-label="Иерархия агентов и регламенты между ними">
      {rules.map(rule => {
        const from = agents.find(agent => agent.id === rule.from)!
        const to = agents.find(agent => agent.id === rule.to)!
        const lit = linkLit(rule)
        const fired = callOf(rule.id)?.fired
        const skipped = hasRun && !fired
        const stroke = lit ? to.accent : skipped ? '#c9cee0' : '#aeb6cf'
        const gap = to.level - from.level
        const path = gap === 1
          ? `M ${CX} ${top(from.level) + NODE_H} L ${CX} ${top(to.level)}`
          : `M ${RIGHT} ${middle(from.level)} C ${RIGHT + 170} ${middle(from.level)},` +
            ` ${RIGHT + 170} ${middle(to.level)}, ${RIGHT} ${middle(to.level)}`
        const labelX = gap === 1 ? CX : RIGHT + 128
        const labelY = gap === 1
          ? (top(from.level) + NODE_H + top(to.level)) / 2
          : (middle(from.level) + middle(to.level)) / 2
        return <g key={rule.id}>
          <path d={path} fill="none" stroke={stroke}
            strokeWidth={lit ? 3 : 1.8}
            strokeDasharray={lit ? '9 7' : skipped ? '4 6' : undefined}
            className={lit ? 'hq-flow' : undefined} />
          <circle cx={labelX} cy={labelY} r={15} fill="#fff" stroke={stroke} strokeWidth={lit ? 2.5 : 1.6} />
          <text x={labelX} y={labelY + 4} textAnchor="middle" fontSize="12" fontWeight="700"
            fill={lit ? to.accent : 'var(--muted)'}>{rule.id}</text>
        </g>
      })}

      {agents.map(agent => {
        const node = nodeOf(agent.id)
        const lit = isLit(agent.id)
        const idle = hasRun && node?.status === 'idle'
        const y = top(agent.level)
        return <g key={agent.id} className="hq-node" opacity={idle ? .62 : 1}>
          {lit && <rect x={LEFT - 6} y={y - 6} width={NODE_W + 12} height={NODE_H + 12} rx={24}
            fill="none" stroke={agent.accent} strokeWidth={2} className="hq-pulse" />}
          <rect x={LEFT} y={y} width={NODE_W} height={NODE_H} rx={18}
            fill="#fff" stroke={lit ? agent.accent : 'var(--line)'} strokeWidth={lit ? 2.5 : 1.5} />
          <circle cx={LEFT + 38} cy={y + NODE_H / 2} r={18}
            fill={lit ? agent.accent : '#eef0f8'} />
          <text x={LEFT + 38} y={y + NODE_H / 2 + 6} textAnchor="middle" fontSize="16"
            fontWeight="800" fill={lit ? '#fff' : agent.accent}>{agent.name[0]}</text>
          <text x={LEFT + 68} y={y + 34} fontSize="16" fontWeight="700"
            fill="#141931" letterSpacing="-.3px">{agent.name}</text>
          <text x={LEFT + 68} y={y + 56} fontSize="12.5" fill="#545d78">{agent.role}</text>
          {node && node.findings.length > 0 && <>
            <rect x={RIGHT - 54} y={y + NODE_H / 2 - 14} width={38} height={28} rx={14}
              fill={agent.accent} opacity={lit ? 1 : .35} />
            <text x={RIGHT - 35} y={y + NODE_H / 2 + 5} textAnchor="middle" fontSize="14"
              fontWeight="800" fill="#fff">{node.findings.length}</text>
          </>}
          {idle && <text x={RIGHT - 16} y={y + NODE_H / 2 + 5} textAnchor="end" fontSize="12"
            fill="#545d78">не вызывали</text>}
        </g>
      })}
    </svg>
    <p className="!mt-1 !text-sm">
      Вертикальные связи — подчинение, дуга справа — прямой вызов через голову: финдиректор
      поднимает аудитора сам, когда деньги горят. Цифра в кружке на узле — сколько находок
      принёс агент.
    </p>
  </section>
}
