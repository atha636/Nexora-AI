import { Menu, PanelLeftClose, PanelLeftOpen, LogOut, Search } from 'lucide-react'
import { Suspense, useEffect, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useT } from '../../i18n'
import { useAuth } from '../../lib/auth'
import VerifyEmailBanner from '../account/VerifyEmailBanner'
import SupportBanner from '../platform/SupportBanner'
import { LanguageSwitcher } from '../ui/LanguageSwitcher'
import { MotionToggle } from '../ui/MotionToggle'
import { PageLoader } from '../ui/PageLoader'
import { ThemeToggle } from '../ui/ThemeToggle'
import CommandPalette from './CommandPalette'
import CompanySwitcher from './CompanySwitcher'
import NotificationBell from './NotificationBell'
import ProductTour from './ProductTour'
import Sidebar from './Sidebar'
import { trapTab, useSidebarCollapsed } from './sidebarUtils'

const DESKTOP = '(min-width: 1024px)' // Tailwind's lg: where the sidebar sits beside the page instead of over it

export default function AppLayout() {
  const [open, setOpen] = useState(false) // the mobile / tablet menu
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [collapsed, toggleCollapsed] = useSidebarCollapsed() // the desktop icon rail
  const { user, logout } = useAuth()
  const { t } = useT()
  const location = useLocation()
  const menuButton = useRef<HTMLButtonElement>(null)

  // Keyboard: Ctrl/Cmd+K toggles the command palette, Ctrl/Cmd+B the sidebar (the rail on desktop, the menu elsewhere).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      const k = e.key.toLowerCase()
      if (k === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      } else if (k === 'b') {
        e.preventDefault()
        if (window.matchMedia?.(DESKTOP).matches) toggleCollapsed()
        else setOpen((v) => !v)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [toggleCollapsed])

  // The mobile menu closes on Escape, when the page changes, and when the window becomes wide enough to show the sidebar.
  const [lastPath, setLastPath] = useState(location.pathname)
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname)
    setOpen(false)
  }
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const wide = window.matchMedia?.(DESKTOP)
    const onWide = () => wide?.matches && setOpen(false)
    document.addEventListener('keydown', onKey)
    wide?.addEventListener?.('change', onWide)
    return () => {
      document.removeEventListener('keydown', onKey)
      wide?.removeEventListener?.('change', onWide)
    }
  }, [open])
  // Focus goes into the menu when it opens and back to the button that opened it when it closes.
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open) document.querySelector<HTMLElement>('[data-mobile-menu] [data-autofocus]')?.focus()
    else if (wasOpen.current) menuButton.current?.focus()
    wasOpen.current = open
  }, [open])

  const collapseLabel = collapsed ? t('shell.expandMenu') : t('shell.collapseMenu')

  return (
    <div className="relative isolate flex h-full flex-col print:block print:h-auto">
      <div className="nx-ambient print:hidden" aria-hidden />
      <SupportBanner />
      <VerifyEmailBanner />
      <div className="flex min-h-0 flex-1 print:block">
        <aside
          id="app-sidebar"
          className={`hidden shrink-0 border-r border-line bg-navy-900 transition-[width] duration-200 ease-out motion-reduce:transition-none lg:block print:!hidden ${collapsed ? 'w-[68px]' : 'w-64'}`}
        >
          <Sidebar collapsed={collapsed} />
        </aside>

        {open && (
          <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label={t('shell.main')} data-mobile-menu onKeyDown={trapTab}>
            <button aria-label={t('shell.closeMenu')} tabIndex={-1} className="nx-fade-in absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
            <aside className="nx-drawer-in relative h-full w-72 max-w-[85vw] border-r border-line bg-navy-900 shadow-2xl">
              <Sidebar onNavigate={() => setOpen(false)} onClose={() => setOpen(false)} />
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="print:hidden relative flex h-16 shrink-0 items-center justify-between gap-2 border-b border-line bg-navy-900/60 px-3 backdrop-blur sm:px-6">
            <div className="flex min-w-0 items-center gap-1 sm:gap-2">
              <button
                ref={menuButton}
                aria-label={t('shell.openMenu')}
                aria-expanded={open}
                className="rounded-md p-2 text-slate-300 hover:bg-navy-700 lg:hidden"
                onClick={() => setOpen(true)}
              >
                <Menu className="h-5 w-5" aria-hidden />
              </button>
              <button
                aria-label={collapseLabel}
                title={`${collapseLabel} (Ctrl B)`}
                aria-expanded={!collapsed}
                aria-controls="app-sidebar"
                className="hidden rounded-md p-2 text-slate-400 hover:bg-navy-700 hover:text-white lg:inline-flex"
                onClick={toggleCollapsed}
              >
                {collapsed ? <PanelLeftOpen className="h-5 w-5" aria-hidden /> : <PanelLeftClose className="h-5 w-5" aria-hidden />}
              </button>
              <button
                onClick={() => setPaletteOpen(true)}
                data-tour="search"
                aria-label={t('shell.openPalette')}
                className="hidden items-center gap-2 rounded-lg border border-line bg-navy-950 px-3 py-1.5 text-sm text-slate-500 transition hover:border-slate-500 hover:text-slate-300 sm:flex sm:w-64 lg:w-72"
              >
                <Search className="h-4 w-4" aria-hidden />
                <span className="truncate">{t('shell.search')}</span>
                <kbd className="ml-auto rounded border border-line px-1.5 py-0.5 text-[10px]">Ctrl K</kbd>
              </button>
            </div>
            <div className="flex shrink-0 items-center gap-1 sm:gap-3">
              <button
                aria-label={t('shell.openPalette')}
                onClick={() => setPaletteOpen(true)}
                className="rounded-md p-2 text-slate-400 hover:bg-navy-700 hover:text-white sm:hidden"
              >
                <Search className="h-5 w-5" aria-hidden />
              </button>
              <CompanySwitcher />
              <LanguageSwitcher />
              <MotionToggle className="hidden sm:block" />
              <ThemeToggle />
              <NotificationBell />
              <div className="hidden max-w-[11rem] text-right leading-tight md:block">
                <p className="truncate text-sm font-medium">{user?.full_name}</p>
                <p className="truncate text-xs text-slate-500">
                  {user?.organization.name} · {user?.role_label}
                </p>
              </div>
              <div aria-hidden className="hidden h-8 w-8 shrink-0 place-items-center rounded-full bg-brand text-xs font-semibold text-black sm:grid">
                {user?.full_name.charAt(0).toUpperCase()}
              </div>
              <button
                aria-label={t('shell.signOut')}
                title={t('shell.signOut')}
                onClick={() => logout()}
                className="rounded-md p-2 text-slate-400 hover:bg-navy-700 hover:text-white"
              >
                <LogOut className="h-5 w-5" aria-hidden />
              </button>
            </div>
            <span key={location.pathname} className="nx-route" aria-hidden />
          </header>
          <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 print:overflow-visible print:p-0">
            <div key={location.pathname} className="nx-page">
              {/* Pages load on demand; only the page area waits, the menu and top bar stay put. */}
              <Suspense fallback={<PageLoader />}>
                <Outlet />
              </Suspense>
            </div>
          </main>
        </div>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ProductTour />
    </div>
  )
}
