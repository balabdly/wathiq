'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { LayoutGrid, Menu } from 'lucide-react'
import { useStore } from '@/hooks/useStore'
import {
  getActiveTab, getActiveWathiqApp, getAllowedWathiqApps,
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

function TabRow({ tabs, pathname, label }: { tabs: AppTab[]; pathname: string; label: string }) {
  const selected = getActiveTab(tabs, pathname)
  return (
    <nav aria-label={label} className="wq-tab-scroll" role="navigation">
      {tabs.map(tab => {
        const active = selected?.href === tab.href
        return (
          <Link
            key={tab.href}
            href={tab.href}
            prefetch={false}
            className={`wq-module-tab ${active ? 'is-active' : ''}`}
            aria-current={active ? 'page' : undefined}
            title={tab.label}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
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
  const subgroup = active.subGroups?.find(group =>
    pathname === group.prefix || pathname.startsWith(group.prefix + '/')
  )
  return (
    <div className="wq-module-navigation">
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
      <TabRow tabs={active.tabs} pathname={pathname} label={`أقسام ${active.label}`} />
      {subgroup && (
        <div className="wq-module-subnav">
          <span className="wq-subnav-label">{subgroup.label}</span>
          <TabRow tabs={subgroup.tabs} pathname={pathname} label={`تفاصيل ${subgroup.label}`} />
        </div>
      )}
    </div>
  )
}
