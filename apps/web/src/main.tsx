import { lazy, Suspense, type ComponentType, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Button } from '@heroui/react'
import { motion, MotionConfig, useReducedMotion } from 'motion/react'
import {
  ArrowLeft, ArrowRight, BookOpen, Bot, ChartNoAxesCombined, ChevronRight,
  LayoutGrid, LogOut, Menu, Palette, Pause, Play, Plug, Search, ShoppingBag,
  UserRound, UsersRound, Wallet, X,
} from 'lucide-react'
import type { Department, ModuleInfo, Workspace } from '@mp/core'
import { Orb, Waves } from './Atmosphere'
import '@fontsource-variable/manrope'
import './styles.css'
import { Integrations } from './Integrations'

const icons = {
  sales: ChartNoAxesCombined, design: Palette, procurement: ShoppingBag,
  finance: Wallet, accounting: BookOpen, 'market-analytics': Search, 'ai-agents': Bot,
}
const descriptions = {
  sales: 'Тут будет вестись работа по продажам.',
  design: 'Тут будет вестись работа по дизайну.',
  procurement: 'Тут будет вестись работа по закупкам.',
  finance: 'Тут будет вестись работа по финансам.',
  accounting: 'Тут будет вестись работа по бухгалтерскому учёту.',
  'market-analytics': 'Тут будет вестись работа по аналитике рынка.',
  'ai-agents': 'Здесь ИИ-агенты будут ежедневно проверять продажи и остатки, отсеивать повторные уведомления и сообщать команде о важных изменениях.',
}

type Panel = 'departments' | 'profile' | 'menu'
type Update = 'login' | 'logout' | 'profile'

async function request(action: 'session' | Update, name?: string): Promise<Workspace | null> {
  const res = await fetch('/api/' + action, action === 'session' ? {} : {
    method: action === 'profile' ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  if (!res.ok) throw new Error('Не удалось выполнить запрос. Попробуйте ещё раз.')
  return res.json()
}

function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    return () => node.close()
  }, [])
  return <dialog ref={ref} aria-labelledby="modal-heading" onCancel={close}
    onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div className="dialog-body">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 id="modal-heading">{title}</h2>
        <button className="icon-btn" onClick={close} aria-label="Закрыть"><X /></button>
      </div>
      {children}
    </div>
  </dialog>
}

const screens = new Map(
  Object.entries(import.meta.glob<{ default: ComponentType }>('./modules/*/index.tsx'))
    .map(([path, load]) => [path.split('/')[2], lazy(load)] as const)
)

function DepartmentPage({ department, modules, selected }: {
  department: Department; modules: ModuleInfo[]; selected?: string
}) {
  const links = modules.filter(m => m.department === department.id)
  const current = links.find(m => m.id === selected)
  const Screen = current && screens.get(current.id)
  if (current) return <article className="department">
    <a className="back" href={'#' + department.id}><ArrowLeft size={17} /> {department.name}</a>
    <h1>{current.title}</h1>
    <Suspense fallback={<p>Загружаем модуль…</p>}>
      {Screen ? <Screen /> : <p role="alert">Экран не найден. Пересоберите приложение.</p>}
    </Suspense>
  </article>

  const Icon = icons[department.id]
  return <article className="department">
    <a className="back" href="#"><ArrowLeft size={17} /> На главную</a>
    <div className="flex items-center gap-4">
      <span className="dept-icon"><Icon size={28}/></span>
      <h1>{department.name}</h1>
    </div>
    {links.length ? <nav className="choices mt-6" aria-label="Инструменты отдела">
      {links.map(m => <a key={m.id} href={'#' + department.id + '/' + m.id}>
        {m.title}<ChevronRight className="ml-auto" size={16} />
      </a>)}
    </nav> : <p>{descriptions[department.id]}</p>}
  </article>
}

function App() {
  const [workspace, setWorkspace] = useState<Workspace | null>()
  const [panel, setPanel] = useState<Panel | null>(null)
  const [page, setPage] = useState(location.hash.slice(1))
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const reduced = useReducedMotion()
  const [paused, setPaused] = useState<boolean | null>(null)
  const stopped = paused ?? !!reduced
  const integrations = !!workspace && page === 'profile/integrations'
  const [departmentId, moduleId] = page.split('/')
  const department = workspace?.departments.find(d => d.id === departmentId)

  useEffect(() => {
    request('session').then(setWorkspace).catch(() => setError('Не удалось подключиться к серверу.'))
    const change = () => { setPage(location.hash.slice(1)); setPanel(null); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  useEffect(() => {
    document.title = (integrations ? 'Интеграции · ' : department ? department.name + ' · ' : '') + 'MP Management'
  }, [department, integrations])

  const open = (next: Panel | null) => {
    setError('')
    if (next === 'profile') setName(workspace?.name ?? '')
    setPanel(next)
  }

  async function update(action: Update) {
    setPending(true)
    setError('')
    try {
      const current = await request(action, action === 'profile' ? name.trim() : undefined)
      if (action === 'logout') location.hash = ''
      setWorkspace(current)
      setPanel(null)
    } catch {
      setError('Не удалось выполнить запрос. Проверьте соединение и повторите.')
    } finally { setPending(false) }
  }

  function accountActions() {
    return <>
      <button className="nav-action staff" disabled title="Раздел пока недоступен">
        <UsersRound size={18} /> Сотрудники
      </button>
      <button className="nav-action profile" onClick={() => open('profile')} aria-label="Профиль">
        <span className="avatar"><UserRound size={18}/></span><span>Профиль</span>
      </button>
      <button className="nav-action logout" onClick={() => update('logout')} disabled={pending}>
        <LogOut size={17} /> Выйти
      </button>
    </>
  }

  const links = (picker: boolean) => workspace?.departments.map(d => {
    const Icon = icons[d.id]
    return <a key={d.id} href={'#' + d.id} aria-current={departmentId === d.id ? 'page' : undefined}
      onClick={() => open(null)}>
      {picker && <Icon size={20} />} {d.name}
      {picker && <ChevronRight className="ml-auto" size={16} />}
    </a>
  })

  return <div className={'shell' + (stopped ? ' paused' : '')}>
    <header>
      <a className="logo" href="#" aria-label="MP Management — главная">
        <img src="/mark.svg" alt="" width="34" height="34" />MP Management
      </a>
      {workspace && <>
        <nav className="top-depts" aria-label="Отделы">{links(false)}</nav>
        <div className="account">{accountActions()}</div>
        <button className="icon-btn mobile-menu" aria-label="Меню" onClick={() => open('menu')}><Menu/></button>
      </>}
    </header>
    <main>
      <Waves paused={stopped || !!department || integrations || !!panel} />
      {error && !panel && <div role="alert" className="error">{error}
        <button onClick={() => location.reload()}>Повторить</button>
      </div>}
      {integrations ? <Integrations profile={() => open('profile')} /> :
        department && workspace ? <DepartmentPage department={department} modules={workspace.modules} selected={moduleId} /> :
        <div className="hero">
          <Orb/>
          {workspace !== undefined && <motion.div key={workspace ? 'home' : 'login'}
            initial={reduced ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
            transition={{ duration: .6, ease: [.22, 1, .36, 1] }}>
            {workspace ? <>
              <h1>Это моя система <span>аналитики,</span></h1>
              <p>которая помогает мне зарабатывать больше с&nbsp;помощью&nbsp;ИИ</p>
              <Button className="primary" onPress={() => open('departments')}>
                <LayoutGrid size={18}/> Выбрать отдел <ArrowRight size={19} />
              </Button>
            </> : <>
              <h1>Вход в <span>MP Management</span></h1>
              <p>Демонстрационный режим</p>
              <Button className="primary" isDisabled={pending} onPress={() => update('login')}>
                Войти в демо <ArrowRight size={19} />
              </Button>
            </>}
          </motion.div>}
        </div>}
      {!department && !integrations && <button className="animation-btn" aria-label={stopped ? 'Включить анимацию' : 'Приостановить анимацию'}
        title={stopped ? 'Включить анимацию' : 'Приостановить анимацию'} onClick={() => setPaused(!stopped)}>
        {stopped ? <Play size={16}/> : <Pause size={16}/>}
      </button>}
    </main>
    {workspace && panel && <Dialog key={panel} close={() => open(null)}
      title={panel === 'profile' ? 'Профиль' : panel === 'menu' ? 'Меню' : 'Выберите отдел'}>
      {panel === 'profile' ?
        <form onSubmit={e => { e.preventDefault(); if (name.trim() && !pending) void update('profile') }}>
          <div className="identity"><span className="avatar"><UserRound/></span>
            <div><strong>{workspace.name}</strong><p>Демо-профиль</p></div>
          </div>
          <a className="profile-integrations" href="#profile/integrations" onClick={() => open(null)}>
            <Plug size={20}/> Интеграции <ChevronRight className="ml-auto" size={18}/>
          </a>
          <label htmlFor="name">Имя</label>
          <input id="name" value={name} onChange={e => setName(e.target.value)} required maxLength={40} autoComplete="off"/>
          {error && <p role="alert">{error}</p>}
          <Button type="submit" className="primary w-full" isDisabled={!name.trim() || pending}>Сохранить</Button>
        </form> : <>
          <nav className="choices" aria-label="Выбор отдела">{links(true)}</nav>
          {panel === 'menu' && <div className="menu-actions">{accountActions()}</div>}
        </>}
    </Dialog>}
  </div>
}

createRoot(document.getElementById('root')!).render(<MotionConfig reducedMotion="user"><App /></MotionConfig>)
