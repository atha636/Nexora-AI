import {
  Activity,
  BarChart3,
  BookOpen,
  CheckSquare,
  ClipboardList,
  FileBarChart,
  FileText,
  CopyCheck,
  GitBranch,
  LayoutDashboard,
  ListChecks,
  Mail,
  MessageSquare,
  Settings,
  ShieldCheck,
  Target,
  ThumbsUp,
  Users,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useState, type KeyboardEvent } from 'react'
import type { useT } from '../../i18n'

export type Item = { to: string; label: Parameters<ReturnType<typeof useT>['t']>[0]; icon: LucideIcon; perms?: string[] }
export type Section = { id: string; title: Parameters<ReturnType<typeof useT>['t']>[0]; items: Item[] }

/** The menu, grouped so twenty links read as five short lists. A link with `perms` shows only to people who hold one. */
export const SECTIONS: Section[] = [
  {
    id: 'workspace',
    title: 'nav.sec.workspace',
    items: [
      { to: '/dashboard', label: 'nav.dashboard', icon: LayoutDashboard },
      { to: '/assistant', label: 'nav.assistant', icon: MessageSquare },
      { to: '/leads', label: 'nav.crm', icon: Users },
      { to: '/tasks', label: 'nav.tasks', icon: ListChecks },
      { to: '/quotes', label: 'nav.quotes', icon: FileText },
    ],
  },
  {
    id: 'insights',
    title: 'nav.sec.insights',
    items: [
      { to: '/knowledge', label: 'nav.knowledge', icon: BookOpen },
      { to: '/analytics', label: 'nav.analytics', icon: BarChart3 },
      { to: '/goals', label: 'nav.goals', icon: Target },
      { to: '/reports', label: 'nav.reports', icon: FileBarChart },
      { to: '/data-quality', label: 'nav.dataQuality', icon: CopyCheck },
    ],
  },
  {
    id: 'automation',
    title: 'nav.sec.automation',
    items: [
      { to: '/workflows', label: 'nav.workflows', icon: GitBranch },
      { to: '/emails', label: 'nav.emails', icon: Mail },
      { to: '/approvals', label: 'nav.approvals', icon: CheckSquare },
      { to: '/lead-forms', label: 'nav.leadForms', icon: ClipboardList, perms: ['forms.manage'] },
    ],
  },
  {
    id: 'monitoring',
    title: 'nav.sec.monitoring',
    items: [
      { to: '/ai-quality', label: 'nav.aiQuality', icon: ThumbsUp, perms: ['observability.view'] },
      { to: '/observability', label: 'nav.observability', icon: Activity, perms: ['observability.view'] },
    ],
  },
  {
    id: 'admin',
    title: 'nav.sec.admin',
    items: [
      { to: '/teams', label: 'nav.teams', icon: UsersRound, perms: ['teams.manage'] },
      { to: '/roles', label: 'nav.roles', icon: ShieldCheck, perms: ['roles.manage', 'team.manage'] },
      { to: '/settings', label: 'nav.settings', icon: Settings },
    ],
  },
]

const COLLAPSED_KEY = 'nexora_sidebar_collapsed'

/** Whether the desktop sidebar is the narrow icon rail. Remembered in this browser; works without storage too. */
export function useSidebarCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === '1'
    } catch {
      return false
    }
  })
  const toggle = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1')
      } catch {
        /* storage unavailable: it just won't be remembered */
      }
      return !c
    })
  }, [])
  return [collapsed, toggle]
}

/** Keeps Tab inside the open mobile menu, so keyboard users can't wander into the page behind it. */
export function trapTab(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Tab') return
  const focusable = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'))
  if (focusable.length === 0) return
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}