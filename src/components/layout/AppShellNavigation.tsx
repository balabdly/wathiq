'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  ChevronDown, LayoutGrid, Menu, LayoutDashboard, Rocket, ClipboardList, Hammer, Flag,
  ReceiptText, TrendingUp, Wallet, BookOpen, BarChart3, Store, Undo2, FileText,
  Boxes, Warehouse, PackageCheck, List, Package, UsersRound, Network, CalendarCheck,
  CalendarDays, FolderOpen, BriefcaseBusiness, ShieldAlert, HardHat, BadgeCheck,
  Leaf, Truck, UserCheck, Activity, Wrench, Fuel, ShieldCheck, Trash2, Printer,
  Settings2, KeyRound, UserRound, ShoppingCart, Landmark, ClipboardCheck,
  ChartNoAxesColumnIncreasing, type LucideIcon,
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

/**
 * Stable, lightweight icons for each top-level module tab.
 * Fallback is the parent app's icon; no icon lookup/API calls at navigation.
 */
const MODULE_TAB_ICONS: Record<string, LucideIcon> = {
  // Project lifecycle
  '/projects/monitoring': LayoutDashboard,
  '/projects/initiation/projects': Rocket,
  '/projects/planning': ClipboardList,
  '/projects/execution': Hammer,
  '/projects/close': Flag,
  '/projects/teams': UsersRound,
  // Finance
  '/finance': LayoutDashboard,
  '/finance/invoices': ReceiptText,
  '/finance/expenses': TrendingUp,
  '/finance/treasury': Wallet,
  '/finance/accounting': BookOpen,
  '/finance/statements': BarChart3,
  // Purchases
  '/finance/purchases': LayoutDashboard,
  '/finance/purchases/orders': ClipboardList,
  '/finance/purchases/vendors': Store,
  '/finance/purchases/invoices': ReceiptText,
  '/finance/purchases/returns': Undo2,
  '/finance/purchases/debitnotes': FileText,
  // Stores and inventory
  '/inventory': LayoutDashboard,
  '/inventory/materials': Boxes,
  '/inventory/warehouses': Warehouse,
  '/inventory/projects': PackageCheck,
  '/inventory/movements': List,
  '/inventory/pmc': Package,
  // HR
  '/hr/dashboard': LayoutDashboard,
  '/hr': UsersRound,
  '/hr/org': Network,
  '/hr/attendance': CalendarCheck,
  '/hr/leaves': CalendarDays,
  '/hr/payroll': Wallet,
  '/hr/documents': FolderOpen,
  '/hr/jobs': BriefcaseBusiness,
  '/hr/disciplinary': ShieldAlert,
  // Self service
  '/my-hr': LayoutDashboard,
  '/my-hr/attendance': CalendarCheck,
  '/my-hr/leaves': CalendarDays,
  '/my-hr/payroll': Wallet,
  '/my-hr/disciplinary': ShieldAlert,
  // QHSE and visits
  '/qhse': LayoutDashboard,
  '/qhse/safety': HardHat,
  '/qhse/quality': BadgeCheck,
  '/qhse/environment': Leaf,
  '/visits': ClipboardCheck,
  // Fleet
  '/fleet': LayoutDashboard,
  '/fleet/units': Truck,
  '/fleet/assignments': UserCheck,
  '/fleet/operator': Activity,
  '/fleet/maintenance': Wrench,
  '/fleet/fuel': Fuel,
  '/fleet/compliance': ShieldCheck,
  // Fixed assets
  '/assets': Boxes,
  '/assets/depreciation': TrendingUp,
  '/assets/maintenance': Wrench,
  '/assets/disposal': Trash2,
  // Reports
  '/reports': BarChart3,
  '/reports/executive': ChartNoAxesColumnIncreasing,
  '/reports/project-profitability': TrendingUp,
  '/reports/finance': Landmark,
  '/reports/projects': FolderOpen,
  '/reports/inventory': Package,
  '/reports/hr': UsersRound,
  '/reports/visits': ClipboardCheck,
  '/reports/qhse': ShieldCheck,
  '/reports/team-workload': Activity,
  // Settings
  '/settings': Settings2,
  '/settings/employees': UsersRound,
  '/settings/permissions': KeyRound,
  '/settings/user': UserRound,
  '/settings/print': Printer,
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
  tabs, pathname, label, subGroups, appIcon,
}: {
  tabs: AppTab[]
  pathname: string
  label: string
  subGroups?: WathiqApp['subGroups']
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
          const TabIcon = MODULE_TAB_ICONS[tab.href] ?? appIcon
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
                aria-current={active ? 'page' : undefined}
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
                <TabIcon size={17} strokeWidth={2} aria-hidden="true" />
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
  if (!active || !allowed.some(app => app.id === active.id)) return null

  const Icon = active.icon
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
        <Link href="/dashboard" prefetch={false} className="wq-back-to-apps">
          <LayoutGrid size={16} aria-hidden="true" />
          <span>جميع التطبيقات</span>
        </Link>
      </div>
      <TabRow tabs={active.tabs} pathname={pathname} label={`أقسام ${active.label}`} subGroups={active.subGroups} appIcon={Icon} />
    </div>
  )
}
