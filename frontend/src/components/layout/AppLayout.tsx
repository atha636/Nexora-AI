import CompanyLogo from '../company/CompanyLogo'
import SupportBanner from '../platform/SupportBanner'
import { Logo } from '../ui/Logo'
import CommandPalette from './CommandPalette'
import NotificationBell from './NotificationBell'
import ProductTour from './ProductTour'
import { LanguageSwitcher } from '../ui/LanguageSwitcher'
import { ThemeToggle } from '../ui/ThemeToggle'
import {
  BarChart3,
  Target,
  FileBarChart,
  BookOpen,
  CheckSquare,
  GitBranch,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  UsersRound,
  Mail,
  Activity,
  ThumbsUp,
  ClipboardList,
  Menu,
  Settings,
  Users,
  X,
  ListChecks,
  MessageSquare,
  Search,
  ShieldAlert,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { approvalsApi, tasksApi } from '../../lib/api'
import { useT } from '../../i18n'
import { useAuth } from '../../lib/auth'

const nav = [
  { to: '/dashboard', label: 'nav.dashboard' as const, icon: LayoutDashboard },
  { to: '/assistant', label: 'nav.assistant' as const, icon: MessageSquare },
  { to: '/leads', label: 'nav.crm' as const, icon: Users },
  { to: '/tasks', label: 'nav.tasks' as const, icon: ListChecks },
  { to: '/knowledge', label: 'nav.knowledge' as const, icon: BookOpen },
  { to: '/analytics', label: 'nav.analytics' as const, icon: BarChart3 },
  { to: '/goals', label: 'nav.goals' as const, icon: Target },
  { to: '/reports', label: 'nav.reports' as const, icon: FileBarChart },
  { to: '/workflows', label: 'nav.workflows' as const, icon: GitBranch },
  { to: '/emails', label: 'nav.emails' as const, icon: Mail },
  { to: '/approvals', label: 'nav.approvals' as const, icon: CheckSquare },
  { to: '/lead-forms', label: 'nav.leadForms' as const, icon: ClipboardList, perms: ['forms.manage'] },
  { to: '/ai-quality', label: 'nav.aiQuality' as const, icon: ThumbsUp, perms: ['observability.view'] },
  { to: '/observability', label: 'nav.observability' as const, icon: Activity, perms: ['observability.view'] },
  { to: '/teams', label: 'nav.teams' as const, icon: UsersRound, perms: ['teams.manage'] },
  { to: '/roles', label: 'nav.roles' as const, icon: ShieldCheck, perms: ['roles.manage', 'team.manage'] },
  { to: '/settings', label: 'nav.settings' as const, icon: Settings },
]

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pending = useQuery({ queryKey: ['approvals', 'pending'], queryFn: () => approvalsApi.list('pending'), refetchInterval: 60_000 })
  const tasks = useQuery({ queryKey: ['tasks-summary'], queryFn: tasksApi.summary, refetchInterval: 60_000 }) // also creates due reminders
  const { user, can } = useAuth()
  const { t } = useT()
  const pendingCount = pending.data?.pending ?? 0
  const taskBadge = tasks.data?.overdue ? { n: tasks.data.overdue, tone: 'bg-red-500/20 text-red-300', label: t('shell.overdue', { n: tasks.data.overdue }) } : tasks.data?.open ? { n: tasks.data.open, tone: 'bg-navy-700 text-slate-300', label: t('shell.openTasks', { n: tasks.data.open }) } : null
  return (
    <nav aria-label={t('shell.main')} className="flex h-full flex-col gap-1 p-4">
      <div className="mb-6 flex items-center gap-2.5 px-2">
        {user ? <CompanyLogo org={user.organization} size={36} /> : <Logo size={36} />}
        <div className="min-w-0 leading-tight">
          <p className="truncate text-base font-semibold tracking-tight" title={user?.organization.name}>
            {user?.organization.name ?? 'Nexora AI'}
          </p>
          <p className="text-[11px] text-slate-500">Nexora AI</p>
        </div>
      </div>
      {user?.is_platform_admin && !user.support && (
        <NavLink to="/platform" onClick={onNavigate} className={({ isActive }) => `mb-2 flex items-center gap-3 rounded-lg border border-brand/30 px-3 py-2 text-sm font-medium transition-colors ${isActive ? 'bg-brand/20 text-white' : 'text-brand hover:bg-navy-700'}`}>
          <ShieldAlert className="h-4 w-4" aria-hidden /> Platform console
        </NavLink>
      )}
      {nav.filter((n) => !n.perms || n.perms.some((p) => can(p))).map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/dashboard'}
          data-tour={`nav-${to.slice(1)}`}
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              isActive
                ? 'bg-brand/20 text-white'
                : 'text-slate-400 hover:bg-navy-700 hover:text-white'
            }`
          }
        >
          <Icon className="h-4 w-4" aria-hidden />
          {t(label)}
          {to === '/tasks' && taskBadge && (
            <span aria-label={taskBadge.label} className={`ml-auto rounded-full px-2 text-xs ${taskBadge.tone}`}>
              {taskBadge.n}
            </span>
          )}
          {to === '/approvals' && pendingCount > 0 && (
            <span aria-label={t('shell.pending', { n: pendingCount })} className="ml-auto rounded-full bg-amber-500/20 px-2 text-xs text-amber-300">
              {pendingCount}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

export default function AppLayout() {
  const [open, setOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const { user, logout } = useAuth()
  const { t } = useT()
  const location = useLocation()

  // Ctrl+K (Cmd+K on Mac) toggles the command palette from anywhere in the app.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="flex h-full flex-col print:block print:h-auto">
      <SupportBanner />
      <div className="flex min-h-0 flex-1 print:block">
      <aside className="hidden w-64 shrink-0 border-r border-line bg-navy-900 lg:block print:!hidden">
        <Sidebar />
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <button
            aria-label={t('shell.closeMenu')}
            className="absolute inset-0 bg-black/60"
            onClick={() => setOpen(false)}
          />
          <aside className="relative h-full w-64 border-r border-line bg-navy-900">
            <button
              aria-label={t('shell.closeMenu')}
              className="absolute right-3 top-4 rounded-md p-1 text-slate-400 hover:text-white"
              onClick={() => setOpen(false)}
            >
              <X className="h-5 w-5" />
            </button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="print:hidden flex h-16 shrink-0 items-center justify-between border-b border-line bg-navy-900/60 px-4 backdrop-blur sm:px-6">
          <button
            aria-label={t('shell.openMenu')}
            className="rounded-md p-2 text-slate-300 hover:bg-navy-700 lg:hidden"
            onClick={() => setOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </button>
          <button
            onClick={() => setPaletteOpen(true)}
            data-tour="search"
            aria-label={t('shell.openPalette')}
            className="hidden items-center gap-2 rounded-lg border border-line bg-navy-950 px-3 py-1.5 text-sm text-slate-500 transition hover:border-slate-500 hover:text-slate-300 sm:flex sm:w-72"
          >
            <Search className="h-4 w-4" aria-hidden />
            <span>{t('shell.search')}</span>
            <kbd className="ml-auto rounded border border-line px-1.5 py-0.5 text-[10px]">Ctrl K</kbd>
          </button>
          <div className="flex items-center gap-1 sm:gap-3">
            <button
              aria-label={t('shell.openPalette')}
              onClick={() => setPaletteOpen(true)}
              className="rounded-md p-2 text-slate-400 hover:bg-navy-700 hover:text-white sm:hidden"
            >
              <Search className="h-5 w-5" />
            </button>
            <LanguageSwitcher />
            <ThemeToggle />
            <NotificationBell />
            <div className="hidden text-right leading-tight sm:block">
              <p className="text-sm font-medium">{user?.full_name}</p>
              <p className="text-xs text-slate-500">
                {user?.organization.name} · {user?.role_label}
              </p>
            </div>
            <div
              aria-hidden
              className="hidden h-8 w-8 place-items-center rounded-full bg-brand text-black text-xs font-semibold sm:grid"
            >
              {user?.full_name.charAt(0).toUpperCase()}
            </div>
            <button
              aria-label={t('shell.signOut')}
              title={t('shell.signOut')}
              onClick={() => logout()}
              className="rounded-md p-2 text-slate-400 hover:bg-navy-700 hover:text-white"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 print:overflow-visible print:p-0">
          <div key={location.pathname} className="nx-page">
            <Outlet />
          </div>
        </main>
      </div>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ProductTour />
    </div>
  )
}