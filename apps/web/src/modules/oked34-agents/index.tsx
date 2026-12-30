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
      }, 650 * (index + 1)))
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
      @keyframes hqBob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
      @keyframes hqGlow { 0%, 100% { opacity: .12; } 50% { opacity: .32; } }
      @keyframes hqBlink { 0%, 92%, 100% { transform: scaleY(1); } 96% { transform: scaleY(.1); } }
      .hq-flow { animation: hqDash 1s linear infinite; }
      .hq-bob { animation: hqBob 2.4s ease-in-out infinite; }
      .hq-glow { animation: hqGlow 2.4s ease-in-out infinite; }
      .hq-eyes { animation: hqBlink 4.5s linear infinite; transform-origin: center; }
      .hq-seat { transition: opacity .4s ease; }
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

    <Office agents={agents} rules={rules} callOf={callOf} nodeOf={nodeOf}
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

// ── Офис ──────────────────────────────────────────────────────────────────────
// Комната видна сбоку: стена с окном сверху, пол снизу. Начальник сидит у дальней
// стены, подчинённые — ближе к зрителю. Глубина заменяет уровни иерархии.

const ROOM_W = 900
const ROOM_H = 600
const WALL_H = 200

type Seat = { x: number; y: number }

// Посадка по уровню: 0 — у дальней стены, 1 и 2 — впереди слева и справа.
const SEATS: Seat[] = [{ x: 450, y: 280 }, { x: 190, y: 450 }, { x: 710, y: 450 }]
const seatOf = (level: number) => SEATS[level] ?? SEATS[SEATS.length - 1]!

const SKIN = '#f0c9a8'
const DESK = '#e7d8bd'
const DESK_EDGE = '#d4c1a1'

function linkPath(a: Seat, b: Seat) {
  // Соседи по ряду — дуга по полу перед столами.
  if (a.y === b.y) {
    return `M ${a.x + 108} ${a.y + 55} C ${a.x + 180} ${a.y + 120},` +
      ` ${b.x - 180} ${b.y + 120}, ${b.x - 108} ${b.y + 55}`
  }
  const dir = b.x > a.x ? 1 : -1
  return `M ${a.x + dir * 100} ${a.y + 66} C ${a.x + dir * 130} ${a.y + 95},` +
    ` ${b.x - dir * 90} ${b.y - 35}, ${b.x - dir * 102} ${b.y + 2}`
}

function linkLabel(a: Seat, b: Seat) {
  if (a.y === b.y) return { x: (a.x + b.x) / 2, y: a.y + 108 }
  const dir = b.x > a.x ? 1 : -1
  return { x: (a.x + dir * 100 + b.x - dir * 102) / 2, y: (a.y + 66 + b.y + 2) / 2 }
}

function Office({ agents, rules, callOf, nodeOf, isLit, linkLit, hasRun }: {
  agents: Agent[]
  rules: Rule[]
  callOf: (ruleId: string) => Call | undefined
  nodeOf: (id: AgentId) => AgentNode | undefined
  isLit: (id: AgentId) => boolean
  linkLit: (rule: Rule) => boolean
  hasRun: boolean
}) {
  return <section className="mt-6 overflow-hidden rounded-2xl border"
    style={{ borderColor: 'var(--line)' }}>
    <svg viewBox={`0 0 ${ROOM_W} ${ROOM_H}`} width="100%" height="auto"
      role="img" aria-label="Офис агентов: кто где сидит и кто кого поднимает">
      <defs>
        <linearGradient id="hqWall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f6f8ff" /><stop offset="100%" stopColor="#e9edfa" />
        </linearGradient>
        <linearGradient id="hqFloor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#efe8dc" /><stop offset="100%" stopColor="#e0d6c6" />
        </linearGradient>
        <linearGradient id="hqGlass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#cfe8ff" /><stop offset="100%" stopColor="#f3faff" />
        </linearGradient>
      </defs>

      <rect x="0" y="0" width={ROOM_W} height={WALL_H} fill="url(#hqWall)" />
      <rect x="0" y={WALL_H} width={ROOM_W} height={ROOM_H - WALL_H} fill="url(#hqFloor)" />
      <rect x="0" y={WALL_H - 10} width={ROOM_W} height="10" fill="#dfe3f0" />
      {[260, 330, 410, 500].map(y =>
        <line key={y} x1="0" y1={y} x2={ROOM_W} y2={y} stroke="#d8cdba" strokeWidth="1.5" opacity=".5" />)}

      <Window />
      <Board />
      <Clock />
      <Plant />

      {rules.map(rule => {
        const from = agents.find(agent => agent.id === rule.from)
        const to = agents.find(agent => agent.id === rule.to)
        if (!from || !to) return null
        const a = seatOf(from.level)
        const b = seatOf(to.level)
        const lit = linkLit(rule)
        const fired = callOf(rule.id)?.fired
        const skipped = hasRun && !fired
        const stroke = lit ? to.accent : skipped ? '#c9bda8' : '#b9ae9a'
        const d = linkPath(a, b)
        const label = linkLabel(a, b)
        return <g key={rule.id}>
          <path d={d} fill="none" stroke={stroke} strokeWidth={lit ? 3.5 : 2}
            strokeLinecap="round"
            strokeDasharray={lit ? '10 8' : skipped ? '3 7' : '8 8'}
            className={lit ? 'hq-flow' : undefined} opacity={lit ? 1 : .7} />
          {lit && <g>
            <animateMotion dur="2.4s" repeatCount="indefinite" path={d} rotate="auto" />
            <rect x="-11" y="-8" width="22" height="16" rx="3" fill="#fff"
              stroke={to.accent} strokeWidth="1.6" />
            <path d="M -11 -8 L 0 1 L 11 -8" fill="none" stroke={to.accent} strokeWidth="1.6" />
          </g>}
          <circle cx={label.x} cy={label.y} r={16} fill="#fff" stroke={stroke}
            strokeWidth={lit ? 2.5 : 1.6} />
          <text x={label.x} y={label.y + 4} textAnchor="middle" fontSize="12" fontWeight="700"
            fill={lit ? to.accent : '#8d8270'}>{rule.id}</text>
        </g>
      })}

      {agents.map(agent => {
        const node = nodeOf(agent.id)
        return <Workstation key={agent.id} agent={agent} seat={seatOf(agent.level)}
          lit={isLit(agent.id)} idle={hasRun && node?.status === 'idle'}
          count={node?.findings.length ?? 0} />
      })}
    </svg>
    <p className="!mt-0 bg-white px-5 py-4 !text-sm">
      Начальник сидит у дальней стены, подчинённые — ближе к нам. Пунктир между столами
      и есть регламент: когда он срабатывает, по нему летит письмо. Облачко над головой —
      сколько находок принёс агент, «z-z-z» — сегодня не вызывали.
    </p>
  </section>
}

function Workstation({ agent, seat, lit, idle, count }: {
  agent: Agent; seat: Seat; lit: boolean; idle: boolean; count: number
}) {
  const boss = agent.level === 0
  return <g className="hq-seat" transform={`translate(${seat.x},${seat.y})`}
    opacity={idle ? .55 : 1}>
    {lit && <ellipse cx="0" cy="72" rx="118" ry="13" fill={agent.accent} className="hq-glow" />}

    {/* кресло */}
    <rect x={-42} y={-124} width={84} height={82} rx={22}
      fill={boss ? '#cfd5ea' : '#d9dced'} />
    <rect x={-42} y={-70} width={84} height={16} rx={8} fill="#c3c9e0" />
    {boss && <rect x={-46} y={-100} width={92} height={10} rx={5} fill="#c3c9e0" />}

    <g className={lit ? 'hq-bob' : undefined}>
      {/* человечек */}
      <rect x={-7} y={-72} width={14} height={16} fill="#e0b793" />
      <path d={`M -42 4 C -42 -46, 42 -46, 42 4 Z`} fill={agent.accent} />
      <path d="M -9 -44 L 0 -30 L 9 -44 Z" fill="#fff" opacity=".9" />
      {boss && <path d="M 0 -32 L 5 -24 L 0 -4 L -5 -24 Z" fill="#2b2f45" />}
      <circle cx={0} cy={-88} r={24} fill={SKIN} />
      <Hair agent={agent.id} />
      <g className="hq-eyes">
        <circle cx={-8.5} cy={-90} r={2.8} fill="#2b2f45" />
        <circle cx={8.5} cy={-90} r={2.8} fill="#2b2f45" />
      </g>
      {agent.id === 'ad-auditor' && <g stroke="#2b2f45" strokeWidth="1.6" fill="none">
        <circle cx={-8.5} cy={-90} r={7} /><circle cx={8.5} cy={-90} r={7} />
        <line x1={-1.5} y1={-90} x2={1.5} y2={-90} />
      </g>}
      <path d="M -7 -79 Q 0 -72 7 -79" fill="none" stroke="#c98f6a" strokeWidth="2"
        strokeLinecap="round" />
      {/* руки на столе */}
      <rect x={-46} y={-16} width={26} height={17} rx={8.5} fill={agent.accent} />
      <rect x={20} y={-16} width={26} height={17} rx={8.5} fill={agent.accent} />
      <circle cx={-48} cy={-6} r={7} fill={SKIN} />
      <circle cx={48} cy={-6} r={7} fill={SKIN} />
    </g>

    {/* стол */}
    <rect x={-104} y={0} width={208} height={13} rx={3} fill={DESK} />
    <rect x={-104} y={11} width={208} height={4} rx={2} fill={DESK_EDGE} />
    <rect x={-96} y={15} width={192} height={52} rx={7} fill="#f7f9fd" stroke="#e4e7f2" />
    {/* ноутбук */}
    <rect x={-30} y={-21} width={60} height={21} rx={3} fill="#e6eaf6" stroke="#ccd3e8" />
    <rect x={-34} y={-2} width={68} height={4} rx={2} fill="#d3daec" />
    {/* бумаги и кружка */}
    <rect x={-84} y={-8} width={24} height={9} rx={2} fill="#fff" stroke="#dfe4f3" />
    <rect x={-81} y={-13} width={24} height={9} rx={2} fill="#fff" stroke="#dfe4f3" />
    <path d="M 64 -16 h 17 v 9 a 8.5 8.5 0 0 1 -17 0 Z" fill="#fff" stroke="#cdd5e8"
      strokeWidth="1.4" />
    <path d="M 81 -13 q 7 4 0 9" fill="none" stroke="#cdd5e8" strokeWidth="2" />
    <rect x={65.5} y={-15.5} width={14} height={4} rx={1.5} fill="#8b5e3c" />

    <text x={0} y={38} textAnchor="middle" fontSize="14.5" fontWeight="750"
      fill="#141931">{agent.name}</text>
    <text x={0} y={56} textAnchor="middle" fontSize="11.5" fill="#5b6478">{agent.role}</text>

    {(count > 0 || idle) && <Bubble accent={agent.accent} count={count} idle={idle} />}
  </g>
}

function Hair({ agent }: { agent: AgentId }) {
  if (agent === 'fin-director') {
    return <path d="M -24 -92 C -24 -118, 24 -118, 24 -92 C 16 -102, -14 -104, -24 -92 Z"
      fill="#3b3326" />
  }
  if (agent === 'morning-director') {
    return <g fill="#5a3b24">
      <path d="M -24 -90 C -26 -120, 26 -120, 24 -90 C 18 -106, -18 -106, -24 -90 Z" />
      <circle cx={0} cy={-115} r={10} />
    </g>
  }
  return <g fill="#4a4a52">
    <path d="M -24 -94 C -22 -116, 22 -116, 24 -94 C 14 -104, -14 -104, -24 -94 Z" />
  </g>
}

function Bubble({ accent, count, idle }: { accent: string; count: number; idle: boolean }) {
  return <g transform="translate(46,-140)">
    <path d="M -16 20 L -4 12 L -10 12 Z" fill="#fff" stroke="#e4e7f2" strokeWidth="1.5" />
    <rect x={-22} y={-16} width={76} height={30} rx={15} fill="#fff" stroke="#e4e7f2"
      strokeWidth="1.5" />
    {idle
      ? <text x={16} y={5} textAnchor="middle" fontSize="14" fontWeight="700" fill="#9aa1b8">
          z-z-z
        </text>
      : <text x={16} y={5} textAnchor="middle" fontSize="14" fontWeight="700" fill={accent}>
          {count} {count === 1 ? 'находка' : count < 5 ? 'находки' : 'находок'}
        </text>}
  </g>
}

function Window() {
  return <g>
    <rect x={56} y={40} width={190} height={118} rx={10} fill="#fff" stroke="#dfe3f0" strokeWidth="3" />
    <rect x={66} y={50} width={170} height={98} rx={6} fill="url(#hqGlass)" />
    <line x1={151} y1={50} x2={151} y2={148} stroke="#fff" strokeWidth="5" />
    <line x1={66} y1={99} x2={236} y2={99} stroke="#fff" strokeWidth="5" />
    <ellipse cx={108} cy={74} rx={22} ry={11} fill="#fff" opacity=".85" />
    <ellipse cx={196} cy={124} rx={18} ry={9} fill="#fff" opacity=".7" />
  </g>
}

function Board() {
  return <g>
    <rect x={556} y={46} width={176} height={112} rx={8} fill="#fff" stroke="#dfe3f0" strokeWidth="3" />
    <rect x={574} y={66} width={44} height={34} rx={5} fill="#ffe9a8" />
    <rect x={628} y={66} width={44} height={34} rx={5} fill="#c8e8d4" />
    <rect x={682} y={66} width={32} height={34} rx={5} fill="#d8dcff" />
    {[114, 128, 142].map((y, index) =>
      <line key={y} x1={574} y1={y} x2={index === 2 ? 650 : 712} y2={y}
        stroke="#e2e6f1" strokeWidth="4" strokeLinecap="round" />)}
  </g>
}

function Clock() {
  return <g>
    <circle cx={810} cy={92} r={30} fill="#fff" stroke="#dfe3f0" strokeWidth="3" />
    <line x1={810} y1={92} x2={810} y2={74} stroke="#2b2f45" strokeWidth="3" strokeLinecap="round" />
    <line x1={810} y1={92} x2={824} y2={98} stroke="#5b6478" strokeWidth="3" strokeLinecap="round" />
    <circle cx={810} cy={92} r={3} fill="#2b2f45" />
  </g>
}

function Plant() {
  return <g transform="translate(58,250)">
    <path d="M 0 60 L 8 104 L 44 104 L 52 60 Z" fill="#d98b63" />
    <rect x={-4} y={52} width={60} height={12} rx={4} fill="#c97c56" />
    <g fill="#5aa86f">
      <ellipse cx={26} cy={28} rx={11} ry={26} />
      <ellipse cx={6} cy={38} rx={9} ry={20} transform="rotate(-24 6 38)" />
      <ellipse cx={46} cy={38} rx={9} ry={20} transform="rotate(24 46 38)" />
    </g>
  </g>
}
