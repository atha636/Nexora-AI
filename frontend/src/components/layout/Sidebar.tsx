import { useQuery } from '@tanstack/react-query'
import { ShieldAlert, X, type LucideIcon } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { useT } from '../../i18n'
import { approvalsApi, tasksApi } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import CompanyLogo from '../company/CompanyLogo'
import { Logo } from '../ui/Logo'
import { SECTIONS } from './sidebarUtils'

export default function Sidebar({
  collapsed = false,
  onNavigate,
  onClose,
}: {
  /** The narrow icon-only rail (desktop). */
  collapsed?: boolean
  /** Called after a link is chosen (the mobile menu closes itself). */
  onNavigate?: () => void
  /** Given only in the mobile menu: shows the close button. */
  onClose?: () => void
}) {
  const pending = useQuery({ queryKey: ['approvals', 'pending'], queryFn: () => approvalsApi.list('pending'), refetchInterval: 60_000 })
  const tasks = useQuery({ queryKey: ['tasks-summary'], queryFn: tasksApi.summary, refetchInterval: 60_000 }) // also creates due reminders
  const { user, can } = useAuth()
  const { t } = useT()
  const pendingCount = pending.data?.pending ?? 0
  const badges: Record<string, { n: number; tone: string; label: string } | null> = {
    '/tasks': tasks.data?.overdue
      ? { n: tasks.data.overdue, tone: 'bg-red-500/20 text-red-300', label: t('shell.overdue', { n: tasks.data.overdue }) }
      : tasks.data?.open
        ? { n: tasks.data.open, tone: 'bg-navy-700 text-slate-300', label: t('shell.openTasks', { n: tasks.data.open }) }
        : null,
    '/approvals': pendingCount > 0 ? { n: pendingCount, tone: 'bg-amber-500/20 text-amber-300', label: t('shell.pending', { n: pendingCount }) } : null,
  }

  const link = (to: string, text: string, Icon: LucideIcon, extra?: { tour?: string; end?: boolean; badge?: (typeof badges)[string]; accent?: boolean }) => (
    <NavLink
      key={to}
      to={to}
      end={extra?.end}
      data-tour={extra?.tour}
      onClick={onNavigate}
      title={collapsed ? text : undefined}
      aria-label={collapsed ? (extra?.badge ? `${text}, ${extra.badge.label}` : text) : undefined}
      className={({ isActive }) =>
        `relative flex items-center rounded-lg text-sm font-medium transition-colors ${
          collapsed ? 'mx-auto h-10 w-10 justify-center' : 'gap-3 px-3 py-2'
        } ${
          isActive
            ? `bg-brand/15 text-white before:absolute before:inset-y-2 ${collapsed ? 'before:-left-2' : 'before:-left-3'} before:w-[3px] before:rounded-r before:bg-brand`
            : extra?.accent
              ? 'text-brand hover:bg-navy-700'
              : 'text-slate-400 hover:bg-navy-700 hover:text-white'
        }`
      }
    >
      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
      {!collapsed && <span className="min-w-0 flex-1 truncate">{text}</span>}
      {extra?.badge &&
        (collapsed ? (
          <span aria-hidden className="absolute right-1 top-1 h-2 w-2 rounded-full bg-amber-400 ring-2 ring-navy-900" />
        ) : (
          <span aria-label={extra.badge.label} className={`shrink-0 rounded-full px-2 text-xs ${extra.badge.tone}`}>
            {extra.badge.n}
          </span>
        ))}
    </NavLink>
  )

  return (
    <nav aria-label={t('shell.main')} className="flex h-full min-h-0 flex-col">
      <div className={`flex h-16 shrink-0 items-center border-b border-line ${collapsed ? 'justify-center' : 'gap-2.5 px-4'}`}>
        {user ? <CompanyLogo org={user.organization} size={collapsed ? 32 : 36} /> : <Logo size={collapsed ? 32 : 36} />}
        {!collapsed && (
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-base font-semibold tracking-tight" title={user?.organization.name}>
              {user?.organization.name ?? 'Nexora AI'}
            </p>
            <p className="text-[11px] text-slate-500">Nexora AI</p>
          </div>
        )}
        {onClose && (
          <button aria-label={t('shell.closeMenu')} data-autofocus onClick={onClose} className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-navy-700 hover:text-white">
            <X className="h-5 w-5" aria-hidden />
          </button>
        )}
      </div>

      {/* Only this middle part scrolls, so the company name above and the last links below are never cut off. */}
      <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain py-3 ${collapsed ? 'px-2' : 'px-3'}`}>
        {user?.is_platform_admin && !user.support && (
          <div className="mb-1">{link('/platform', t('nav.platform'), ShieldAlert, { accent: true })}</div>
        )}
        {SECTIONS.map((section) => {
          const items = section.items.filter((i) => !i.perms || i.perms.some((p) => can(p)))
          if (items.length === 0) return null
          return (
            <div key={section.id} role="group" aria-labelledby={collapsed ? undefined : `nav-${section.id}`} aria-label={collapsed ? t(section.title) : undefined} className="mt-4 first:mt-0">
              {collapsed ? (
                <div aria-hidden className="mx-3 mb-2 h-px bg-line" />
              ) : (
                <p id={`nav-${section.id}`} className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {t(section.title)}
                </p>
              )}
              <div className="space-y-0.5">
                {items.map((i) =>
                  link(i.to, t(i.label), i.icon, { tour: `nav-${i.to.slice(1)}`, end: i.to === '/dashboard', badge: badges[i.to] }),
                )}
              </div>
            </div>
          )
        })}
      </div>
    </nav>
  )
}