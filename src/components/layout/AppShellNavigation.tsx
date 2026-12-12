'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  ChevronDown, LayoutGrid, Menu, LayoutDashboard, Rocket, ClipboardList, Hammer, Flag,
  UsersRound, UserRound, CalendarDays, Wallet, FileText, BarChart3, Settings2,
  ShoppingCart, Package, Warehouse, Truck, ShieldCheck, CheckCircle2, ClipboardCheck,
  Landmark, Receipt, ChevronLeft, BriefcaseBusiness, TrendingUp, BookOpen, type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/hooks/useStore'
import {
  getActiveTab, getActiveWathiqApp, getAllowedWathiqApps,
  type AppTab, type WathiqApp,
} from '@/lib/app-navigation'

/** Lightweight, always available application switcher (no database requests). */
export function AppDock({ onOpenMenu }: { onOpenMenu: () => void }) {
  const pathname = usePathname()
  const currentUser = useStore(state => state.currentUser)
  const tenant = useStore(state => state.tenant)
  const apps = getAllowedWathiqApps(currentUser, tenant)
  const activeId = getActiveWathiqApp(pathname)?.id

  return (
    <nav className="wq-app-dock" aria-label="التطبيقات الرئيسية">
      <Link href="/dashboard" prefetch={false} className="wq-dock-home" title="العودة إلى التطبيقات" aria-label="التطبيقات">
        <LayoutGrid size={23} strokeWidth={2} />
      </Link>
      <div className="wq-dock-divider" />
      <div className="wq-dock-links">
        {apps.map(app => {
          const Icon = app.icon
          return (
            <Link
              href={app.href}
              prefetch={false}
              className={`wq-dock-link ${app.id === activeId ? 'is-active' : ''}`}
              aria-current={app.id === activeId ? 'page' : undefined}
              aria-label={app.label}
              title={app.label}
              key={app.id}
            >
              <span className={`wq-dock-symbol wq-tone-${app.tone}`}>
                <Icon size={20} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <span className="wq-dock-label">{app.label}</span>
            </Link>
          )
        })}
      </div>
      <button type="button" className="wq-dock-full-menu" onClick={onOpenMenu} title="كل القوائم" aria-label="فتح القائمة المفصلة">
        <Menu size={20} aria-hidden="true" />
        <span>القائمة</span>
      </button>
    </nav>
  )
}

const PROJECT_STAGE_ICONS: Record<string, LucideIcon> = {
  '/projects/monitoring': LayoutDashboard,
  '/projects/initiation/projects': Rocket,
  '/projects/planning': ClipboardList,
  '/projects/execution': Hammer,
  '/projects/close': Flag,
}

/**
 * Semantic icons for the shared application navigation. Unknown/tenant-specific
 * routes fall back to the application's own icon, so all tabs stay consistent.
 */
const COMMON_TAB_ICONS: Record<string, LucideIcon> = {
  '/projects/teams': UsersRound,
  '/finance': LayoutDashboard,
  '/finance/invoices': Receipt,
  '/finance/expenses': Wallet,
  '/finance/treasury': Landmark,
  '/finance/accounting': BookOpen,
  '/finance/statements': BarChart3,
  '/finance/purchases': ShoppingCart,
  '/inventory': LayoutDashboard,
  '/inventory/materials': Package,
  '/inventory/warehouses': Warehouse,
  '/inventory/projects': BriefcaseBusiness,
  '/inventory/movements': ClipboardList,
  '/inventory/pmc': ClipboardCheck,
  '/hr/dashboard': LayoutDashboard,
  '/hr': UsersRound,
  '/hr/org': UsersRound,
  '/hr/attendance': CalendarDays,
  '/hr/leaves': CalendarDays,
  '/hr/payroll': Wallet,
  '/hr/documents': FileText,
  '/hr/jobs': BriefcaseBusiness,
  '/hr/disciplinary': ShieldCheck,
  '/my-hr': UserRound,
  '/my-hr/attendance': CalendarDays,
  '/my-hr/leaves': CalendarDays,
  '/my-hr/payroll': Wallet,
  '/my-hr/disciplinary': ShieldCheck,
  '/qhse': LayoutDashboard,
  '/qhse/safety': ShieldCheck,
  '/qhse/quality': CheckCircle2,
  '/qhse/environment': ClipboardCheck,
  '/visits': ClipboardCheck,
  '/fleet': LayoutDashboard,
  '/fleet/units': Truck,
  '/fleet/assignments': UsersRound,
  '/fleet/operator': ClipboardList,
  '/fleet/maintenance': Hammer,
  '/fleet/fuel': TrendingUp,
  '/fleet/compliance': ShieldCheck,
  '/assets': Package,
  '/assets/depreciation': TrendingUp,
  '/assets/maintenance': Hammer,
  '/assets/disposal': Receipt,
  '/reports': BarChart3,
  '/reports/executive': LayoutDashboard,
  '/reports/project-profitability': TrendingUp,
  '/reports/finance': Wallet,
  '/reports/projects': BriefcaseBusiness,
  '/reports/inventory': Warehouse,
  '/reports/hr': UsersRound,
  '/reports/visits': ClipboardCheck,
  '/reports/qhse': ShieldCheck,
  '/reports/team-workload': UsersRound,
  '/settings': Settings2,
  '/settings/employees': UsersRound,
  '/settings/permissions': ShieldCheck,
  '/settings/user': UserRound,
  '/settings/print': FileText,
}

export function iconForAppTab(href: string, appId: string, fallback: LucideIcon): LucideIcon {
  if (appId === 'projects') return PROJECT_STAGE_ICONS[href] || fallback
  return COMMON_TAB_ICONS[href] || fallback
}

type OpenTabMenu = {
  href: string
  pathname: string
  right: number
}

/**
 * Parent tabs remain regular navigation links. The neighboring chevron opens
 * their existing child routes without an extra row of tabs.
 *
 * The dropdown is a sibling of the horizontal scroller so it cannot be
 * clipped by overflow-x: auto, even on narrow mobile screens.
 */
function TabRow({
  tabs, pathname, label, subGroups, appId, appIcon,
}: {
  tabs: AppTab[]
  pathname: string
  label: string
  subGroups?: WathiqApp['subGroups']
  appId: string
  appIcon: LucideIcon
}) {
  const selected = getActiveTab(tabs, pathname, subGroups)
  const [opened, setOpened] = useState<OpenTabMenu | null>(null)
  const zoneRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement | null>(null)
  const currentMenu = opened?.pathname === pathname ? opened : null
  const expandedGroup = subGroups?.find(group => group.prefix === currentMenu?.href)

  useEffect(() => {
    if (!currentMenu) return

    const onOutsideClick = (event: PointerEvent) => {
      if (!zoneRef.current?.contains(event.target as Node)) setOpened(null)
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpened(null)
      toggleRef.current?.focus()
    }
    document.addEventListener('pointerdown', onOutsideClick)
    document.addEventListener('keydown', onEscape)
    return () => {
      document.removeEventListener('pointerdown', onOutsideClick)
      document.removeEventListener('keydown', onEscape)
    }
  }, [currentMenu])

  function toggleDropdown(href: string, button: HTMLButtonElement) {
    if (currentMenu?.href === href) {
      setOpened(null)
      return
    }
    const zoneRect = zoneRef.current?.getBoundingClientRect()
    const buttonRect = button.getBoundingClientRect()
    const availableWidth = zoneRect?.width ?? 320
    const menuWidth = Math.min(286, availableWidth - 16, window.innerWidth - 24)
    const idealRight = zoneRect ? zoneRect.right - buttonRect.right : 8
    const right = Math.max(8, Math.min(idealRight, availableWidth - menuWidth - 8))
    toggleRef.current = button
    setOpened({ href, pathname, right })
  }

  return (
    <div className="wq-tab-zone wq-unified-tab-zone" ref={zoneRef}>
      <nav aria-label={label} className="wq-tab-scroll">
        {tabs.map(tab => {
          const TabIcon = iconForAppTab(tab.href, appId, appIcon)
          const active = selected?.href === tab.href
          const group = subGroups?.find(item => item.prefix === tab.href)
          const expanded = currentMenu?.href === tab.href
          if (!group || group.tabs.length === 0) {
            return (
              <Link
                key={tab.href}
                href={tab.href}
                prefetch={false}
                className={`wq-module-tab ${active ? 'is-active' : ''}`}
                aria-current={active ? (appId === 'finance' && pathname !== tab.href ? 'location' : 'page') : undefined}
                title={tab.label}
              >
                <TabIcon size={17} strokeWidth={2} aria-hidden="true" />
                {tab.label}
              </Link>
            )
          }
          const menuId = `wq-tab-children-${tab.href.replace(/[^a-z0-9]+/gi, '-')}`
          return (
            <div key={tab.href} className={`wq-tab-entry ${active ? 'is-active' : ''}`}>
              <Link
                href={tab.href}
                prefetch={false}
                className="wq-module-tab"
                aria-current={active ? 'page' : undefined}
                onClick={() => setOpened(null)}
              >
                {TabIcon && <TabIcon size={17} strokeWidth={2} aria-hidden="true" />}
                {tab.label}
              </Link>
              <button
                type="button"
                className={`wq-tab-chevron ${expanded ? 'is-open' : ''}`}
                onClick={event => toggleDropdown(tab.href, event.currentTarget)}
                aria-label={`عرض فروع ${tab.label}`}
                aria-expanded={expanded}
                aria-controls={expanded ? menuId : undefined}
              >
                <ChevronDown size={15} aria-hidden="true" />
              </button>
            </div>
          )
        })}
      </nav>
      {currentMenu && expandedGroup && (
        <nav
          id={`wq-tab-children-${expandedGroup.prefix.replace(/[^a-z0-9]+/gi, '-')}`}
          className="wq-tab-dropdown"
          aria-label={`فروع ${expandedGroup.label}`}
          style={{ right: currentMenu.right }}
        >
          <div className="wq-tab-dropdown-title">{expandedGroup.label}</div>
          {expandedGroup.tabs.map(child => {
            const isActive = getActiveTab(expandedGroup.tabs, pathname)?.href === child.href
            return (
              <Link
                key={child.href}
                href={child.href}
                prefetch={false}
                className={`wq-tab-dropdown-link ${isActive ? 'is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setOpened(null)}
              >
                {child.label}
              </Link>
            )
          })}
        </nav>
      )}
    </div>
  )
}

/** Contextual tabs are rendered once in the shared shell, never inside every page. */
export function ModuleTabs() {
  const pathname = usePathname()
  const currentUser = useStore(state => state.currentUser)
  const tenant = useStore(state => state.tenant)
  const active = getActiveWathiqApp(pathname)
  const allowed = getAllowedWathiqApps(currentUser, tenant)
  const financeNavigation = useRef<HTMLDivElement>(null)
  const visible = allowed.some(app => app.id === active?.id)
  const isFinance = active?.id === 'finance'

  useEffect(() => {
    const currentLinks = financeNavigation.current?.querySelectorAll<HTMLElement>('nav [aria-current]')
    currentLinks?.forEach(link => {
      const row = link.closest('nav')
      if (!row) return
      const bounds = row.getBoundingClientRect()
      const item = link.getBoundingClientRect()
      const left = item.left < bounds.left ? item.left - bounds.left - 6
        : item.right > bounds.right ? item.right - bounds.right + 6 : 0
      if (left !== 0) row.scrollBy({ left })
    })
  }, [pathname, isFinance, visible])

  if (!active || !visible) return null

  const Icon = active.icon
  const currentSection = isFinance ? getActiveTab(active.tabs, pathname) : undefined
  const sectionGroup = active.subGroups?.find(group => group.prefix === currentSection?.href)
  // Finance section roots redirect to their default child pages.
  const sectionTabs = sectionGroup?.tabs.filter(tab => tab.href !== sectionGroup.prefix) ?? []
  const currentPage = getActiveTab(sectionTabs, pathname)

  if (isFinance) {
    return (
      <div className="wq-module-navigation wq-unified-navigation wq-finance-navigation" ref={financeNavigation}>
        <div className="wq-module-heading">
          <div className={`wq-module-heading-icon wq-tone-${active.tone}`} aria-hidden="true">
            <Icon size={21} strokeWidth={1.9} />
          </div>
          <div className="wq-finance-location">
            <strong>{active.label}</strong>
            {sectionGroup && (
              <>
                <ChevronLeft size={15} aria-hidden="true" />
                <span>{sectionGroup.label}</span>
              </>
            )}
          </div>
        </div>
        <TabRow tabs={active.tabs} pathname={pathname} label={`أقسام ${active.label}`} appId={active.id} appIcon={active.icon} />
        {sectionGroup && (
          <nav className="wq-finance-subtabs" aria-label={`صفحات ${sectionGroup.label}`}>
            {sectionTabs.map(tab => (
              <Link
                key={tab.href}
                href={tab.href}
                prefetch={false}
                aria-current={currentPage?.href === tab.href ? (pathname === tab.href ? 'page' : 'location') : undefined}
              >
                {tab.label}
              </Link>
            ))}
          </nav>
        )}
      </div>
    )
  }

  return (
    <div className="wq-module-navigation wq-unified-navigation">
      <div className="wq-module-heading">
        <div className={`wq-module-heading-icon wq-tone-${active.tone}`} aria-hidden="true">
          <Icon size={21} strokeWidth={1.9} />
        </div>
        <div className="wq-module-heading-text">
          <strong>{active.label}</strong>
          <span>{active.description}</span>
        </div>
      </div>
      <TabRow tabs={active.tabs} pathname={pathname} label={`أقسام ${active.label}`} subGroups={active.subGroups} appId={active.id} appIcon={active.icon} />
    </div>
  )
}
