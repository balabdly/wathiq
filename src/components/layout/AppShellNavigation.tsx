'use client'

import Link from 'next/link'
import IntentLink from './IntentLink'
import { usePathname } from 'next/navigation'
import {
  LayoutGrid, Menu, LayoutDashboard, Rocket, ClipboardList, Hammer, Flag,
  UsersRound, UserRound, CalendarDays, Wallet, FileText, BarChart3, Settings2,
  ShoppingCart, Package, Warehouse, Truck, ShieldCheck, CheckCircle2, ClipboardCheck,
  Landmark, Receipt, ChevronLeft, BriefcaseBusiness, TrendingUp, BookOpen, type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useStore } from '@/hooks/useStore'
import {
  canSeeAppTab, getActiveTab, getActiveWathiqApp, getAllowedWathiqApps,
  type AppTab,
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
  '/operations': ClipboardList,
  '/operations/services': UsersRound,
  '/operations/review': ClipboardCheck,
  '/operations/profitability': BarChart3,
  '/operations/planning': CalendarDays,
  '/operations/execution': Hammer,
  '/operations/close': ClipboardCheck,
  '/operations/claims': Receipt,
  '/finance': LayoutDashboard,
  '/finance/invoices/clients': UsersRound,
  '/finance/invoices/quotations': ClipboardList,
  '/finance/invoices/list': Receipt,
  '/finance/invoices/extracts': ClipboardCheck,
  '/finance/invoices/contracts': FileText,
  '/finance/invoices/credit-notes': FileText,
  '/finance/expenses': Wallet,
  '/finance/treasury': Landmark,
  '/finance/accounting': BookOpen,
  '/finance/statements': BarChart3,
  '/finance/purchases/vendors': UsersRound,
  '/finance/purchases/orders': ShoppingCart,
  '/finance/purchases/invoices': Receipt,
  '/finance/purchases/returns': Package,
  '/finance/purchases/debitnotes': FileText,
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
  '/hr/reports': BarChart3,
  '/hr/recruitment': BriefcaseBusiness,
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

function TabRow({ tabs, pathname, label, selected, appId, appIcon }: {
  tabs: AppTab[]
  pathname: string
  label: string
  selected?: AppTab
  appId: string
  appIcon: LucideIcon
}) {
  return (
    <div className="wq-unified-tab-zone">
      <nav aria-label={label} className="wq-tab-scroll">
        {tabs.map(tab => {
          const TabIcon = iconForAppTab(tab.href, appId, appIcon)
          const active = selected?.href === tab.href
          return (
            <IntentLink
              key={tab.href}
              href={tab.destination ?? tab.href}
              className={`wq-module-tab ${active ? 'is-active' : ''}`}
              aria-current={active ? (pathname === tab.href ? 'page' : 'location') : undefined}
            >
              <TabIcon size={17} strokeWidth={2} aria-hidden="true" />
              {tab.label}
            </IntentLink>
          )
        })}
      </nav>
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
  const navigation = useRef<HTMLDivElement>(null)
  const visible = allowed.some(app => app.id === active?.id)

  useEffect(() => {
    const container = navigation.current
    if (!container) return

    function revealActiveLinks() {
      container?.querySelectorAll<HTMLElement>('nav [aria-current]').forEach(link => {
        const row = link.closest('nav')
        if (!row) return
        const bounds = row.getBoundingClientRect()
        const item = link.getBoundingClientRect()
        const left = item.left < bounds.left + 6 ? item.left - bounds.left - 6
          : item.right > bounds.right - 6 ? item.right - bounds.right + 6 : 0
        if (left !== 0) row.scrollBy({ left })
      })
    }

    revealActiveLinks()
    // The Arabic web font can change tab widths after the initial render.
    document.fonts.addEventListener('loadingdone', revealActiveLinks)
    window.addEventListener('resize', revealActiveLinks)
    return () => {
      document.fonts.removeEventListener('loadingdone', revealActiveLinks)
      window.removeEventListener('resize', revealActiveLinks)
    }
  }, [pathname, visible])

  if (!active || !visible) return null

  const Icon = active.icon
  const tabs = active.tabs.filter(tab => canSeeAppTab(tab, currentUser))
  const currentSection = getActiveTab(tabs, pathname, active.subGroups)
  const sectionGroup = active.subGroups?.find(group => group.prefix === currentSection?.href)
  const sectionTabs = sectionGroup?.tabs.filter(tab => canSeeAppTab(tab, currentUser)) ?? []
  const currentPage = getActiveTab(sectionTabs, pathname)

  return (
    <div className="wq-module-navigation wq-unified-navigation" ref={navigation}>
      <div className="wq-module-heading">
        <div className={`wq-module-heading-icon wq-tone-${active.tone}`} aria-hidden="true">
          <Icon size={21} strokeWidth={1.9} />
        </div>
        <div className="wq-module-location">
          <strong>{active.label}</strong>
          {sectionGroup && (
            <>
              <ChevronLeft size={15} aria-hidden="true" />
              <span>{sectionGroup.label}</span>
            </>
          )}
        </div>
      </div>
      <TabRow tabs={tabs} pathname={pathname} label={`أقسام ${active.label}`} selected={currentSection} appId={active.id} appIcon={active.icon} />
      {sectionGroup && (
        <nav className="wq-module-subtabs" aria-label={`صفحات ${sectionGroup.label}`}>
          {sectionTabs.map(tab => (
            <IntentLink
              key={tab.href}
              href={tab.destination ?? tab.href}
              aria-current={currentPage?.href === tab.href ? (pathname === tab.href ? 'page' : 'location') : undefined}
            >
              {tab.label}
            </IntentLink>
          ))}
        </nav>
      )}
    </div>
  )
}
