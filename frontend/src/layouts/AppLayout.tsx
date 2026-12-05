import { useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Activity, ChevronLeft, Home, Settings, SlidersHorizontal, Sparkles, Wrench } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { EVERYDAY_MODULES, FLAGSHIP_MODULES } from '@/config/modules'
import { Wordmark, LogoMark } from '@/components/shared/Logo'
import { Select } from '@/components/ui/Select'
import { INTERFACE_LANGUAGES, SPEECH_RECOGNITION_LANGUAGES, type LanguageCode } from '@/config/app'
import { useSettings } from '@/contexts/SettingsContext'
import { cn } from '@/utils/helpers'

function SidebarLink({
  to,
  icon,
  label,
  onNavigate,
}: {
  to: string
  icon: ReactNode
  label: string
  onNavigate?: () => void
}) {
  const { t } = useI18n()
  return (
    <NavLink
      to={to}
      end={to === '/'}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 rounded-xl px-3.5 py-3 font-semibold transition-colors tap-target',
          isActive ? 'bg-lavender-soft text-ink' : 'text-ink-soft hover:bg-surface hover:text-ink',
        )
      }
    >
      {icon}
      <span>{label}</span>
      <span className="sr-only">{t('nav.home') === label ? '' : ''}</span>
    </NavLink>
  )
}

function ModuleLinks({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useI18n()
  return (
    <nav aria-label={t('nav.tools')} className="flex flex-col gap-1">
      <p className="px-3.5 pt-4 pb-1 text-xs font-bold uppercase tracking-wider text-ink-soft">
        {t('nav.flagship')}
      </p>
      {FLAGSHIP_MODULES.map((mod) => (
        <SidebarLink
          key={mod.id}
          to={mod.route}
          icon={<mod.icon size={20} aria-hidden="true" />}
          label={mod.name}
          onNavigate={onNavigate}
        />
      ))}
      <p className="px-3.5 pt-4 pb-1 text-xs font-bold uppercase tracking-wider text-ink-soft">
        {t('nav.everyday')}
      </p>
      {EVERYDAY_MODULES.map((mod) => (
        <SidebarLink
          key={mod.id}
          to={mod.route}
          icon={<mod.icon size={20} aria-hidden="true" />}
          label={mod.name}
          onNavigate={onNavigate}
        />
      ))}
    </nav>
  )
}

function LanguageSelect({ className, id }: { className?: string; id?: string }) {
  const { t } = useI18n()
  const { settings, update } = useSettings()
  return (
    <div className={className}>
      <label htmlFor={id ?? 'language-select'} className="sr-only">
        {t('common.language')}
      </label>
      <Select
        id={id ?? 'language-select'}
        value={settings.language}
        onChange={(e) => update({ language: e.target.value as LanguageCode })}
        className="min-w-32"
      >
        {INTERFACE_LANGUAGES.map((lang) => (
          <option key={lang.code} value={lang.code}>
            {lang.label}
          </option>
        ))}
      </Select>
    </div>
  )
}

/** Speech language preference shown in header — distinct from UI language. */
export function SpeechLanguageSelect({ id }: { id?: string }) {
  const { t } = useI18n()
  const { settings, update } = useSettings()
  return (
    <Select
      id={id}
      label={t('settings.speechLanguage')}
      value={settings.speechLanguage}
      onChange={(e) => update({ speechLanguage: e.target.value })}
    >
      {SPEECH_RECOGNITION_LANGUAGES.map((lang) => (
        <option key={lang.bcp47} value={lang.bcp47}>
          {lang.label}
        </option>
      ))}
    </Select>
  )
}

function Header() {
  const { t } = useI18n()
  const location = useLocation()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  const pageTitle = (() => {
    if (location.pathname === '/') return t('nav.home')
    if (location.pathname === '/tools') return t('tools.title')
    if (location.pathname === '/activity') return t('activity.title')
    if (location.pathname === '/settings') return t('settings.title')
    const mod = [...FLAGSHIP_MODULES, ...EVERYDAY_MODULES].find((m) =>
      location.pathname.startsWith(m.route),
    )
    return mod?.name ?? 'intheloop.'
  })()

  // Close mobile sidebar on navigation
  useEffect(() => {
    setMobileOpen(false)
  }, [location.pathname])

  return (
    <header className="sticky top-0 z-30 border-b border-ink/10 bg-white/90 backdrop-blur">
      <div className="flex items-center gap-3 px-4 lg:px-6 h-16">
        {/* Mobile menu button */}
        <button
          type="button"
          className="lg:hidden grid place-items-center w-11 h-11 rounded-xl hover:bg-surface transition-colors"
          aria-expanded={mobileOpen}
          aria-controls="mobile-sidebar"
          aria-label="Open menu"
          onClick={() => setMobileOpen(true)}
        >
          <SlidersHorizontal size={22} aria-hidden="true" />
        </button>

        {/* Mobile logo */}
        <NavLink to="/" className="lg:hidden flex items-center gap-2" aria-label="intheloop. home">
          <LogoMark size={28} />
        </NavLink>

        <h1 className="hidden sm:block text-lg font-bold text-ink flex-1 min-w-0 truncate">{pageTitle}</h1>

        <div className="ml-auto flex items-center gap-2.5">
          <LanguageSelect className="hidden sm:block" id="header-language" />
          <NavLink
            to="/settings"
            aria-label={t('settings.title')}
            title={t('settings.title')}
            className="grid place-items-center w-11 h-11 rounded-xl hover:bg-surface transition-colors text-ink-soft"
          >
            <Settings size={20} aria-hidden="true" />
          </NavLink>
          <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-ink/10 px-3 py-1.5 text-sm text-ink-soft">
            {t('nav.guest')}
          </span>
        </div>
      </div>

      {/* Mobile sidebar drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Menu">
          <button
            type="button"
            aria-label={t('common.close')}
            className="absolute inset-0 bg-ink/30 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <div id="mobile-sidebar" className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-white shadow-xl flex flex-col overflow-y-auto">
            <div className="flex items-center justify-between px-4 py-4 border-b border-ink/10">
              <Wordmark size={26} />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label={t('common.close')}
                className="grid place-items-center w-11 h-11 rounded-xl hover:bg-surface"
              >
                <ChevronLeft size={22} aria-hidden="true" />
              </button>
            </div>
            <div className="p-3 flex flex-col gap-1">
              <SidebarLink to="/" icon={<Home size={20} aria-hidden="true" />} label={t('nav.home')} />
              <ModuleLinks />
              <SidebarLink to="/assistant" icon={<Sparkles size={20} aria-hidden="true" />} label={t('nav.assistant')} />
              <SidebarLink to="/activity" icon={<Activity size={20} aria-hidden="true" />} label={t('nav.activity')} />
              <SidebarLink to="/settings" icon={<Settings size={20} aria-hidden="true" />} label={t('nav.settings')} />
              <div className="p-3">
                <LanguageSelect id="mobile-language" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Collapse state also affects desktop sidebar below via context */}
      <button
        type="button"
        onClick={() => setCollapsed(!collapsed)}
        aria-expanded={!collapsed}
        aria-controls="desktop-sidebar"
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        className="hidden lg:grid absolute -right-3 top-20 place-items-center w-8 h-8 rounded-full bg-white border border-ink/15 shadow-sm hover:bg-surface transition-colors"
      >
        <ChevronLeft size={16} className={cn('transition-transform', collapsed && 'rotate-180')} aria-hidden="true" />
      </button>
    </header>
  )
}

function BottomNav() {
  const { t } = useI18n()
  const items = [
    { to: '/', label: t('nav.home'), icon: Home },
    { to: '/tools', label: t('nav.tools'), icon: Wrench },
    { to: '/activity', label: t('nav.activity'), icon: Activity },
    { to: '/settings', label: t('nav.settings'), icon: Settings },
  ]
  return (
    <nav
      aria-label={t('nav.tools')}
      className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-ink/10 bg-white/95 backdrop-blur"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="grid grid-cols-4">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              cn(
                'flex flex-col items-center justify-center gap-1 py-2 min-h-[3.5rem] font-semibold text-xs transition-colors',
                isActive ? 'text-purple-deep' : 'text-ink-soft hover:text-ink',
              )
            }
          >
            <item.icon size={22} aria-hidden="true" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  )
}

export default function AppLayout() {
  const { t } = useI18n()

  return (
    <div className="min-h-dvh bg-background">
      {/* Desktop sidebar */}
      <aside
        id="desktop-sidebar"
        className="hidden lg:flex fixed inset-y-0 left-0 z-30 w-64 flex-col border-r border-ink/10 bg-white overflow-y-auto"
      >
        <div className="px-5 py-5">
          <NavLink to="/" aria-label="intheloop. home">
            <Wordmark />
          </NavLink>
        </div>
        <div className="px-3 pb-6 flex flex-col gap-1">
          <SidebarLink to="/" icon={<Home size={20} aria-hidden="true" />} label={t('nav.home')} />
          <SidebarLink to="/tools" icon={<Wrench size={20} aria-hidden="true" />} label={t('nav.tools')} />
          <ModuleLinks />
          <SidebarLink to="/assistant" icon={<Sparkles size={20} aria-hidden="true" />} label={t('nav.assistant')} />
          <SidebarLink to="/activity" icon={<Activity size={20} aria-hidden="true" />} label={t('nav.activity')} />
          <SidebarLink to="/settings" icon={<Settings size={20} aria-hidden="true" />} label={t('nav.settings')} />
        </div>
      </aside>

      <div className="lg:pl-64">
        <Header />
        <main id="main-content" className="px-4 lg:px-8 py-6 pb-28 lg:pb-10 max-w-6xl mx-auto">
          <Outlet />
        </main>
      </div>

      <BottomNav />
    </div>
  )
}
