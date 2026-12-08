'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { ChevronLeft, Home, LayoutGrid, Search, UserRound } from 'lucide-react'
import { useStore } from '@/hooks/useStore'
import { getActiveWathiqApp, getAllowedWathiqApps } from '@/lib/app-navigation'

type SearchDestination = { name: string; href: string }

export default function Topbar() {
  const pathname = usePathname()
  const router = useRouter()
  const currentUser = useStore(state => state.currentUser)
  const tenant = useStore(state => state.tenant)
  const [searchEntry, setSearchEntry] = useState({ pathname: '', value: '' })
  const [focusedPath, setFocusedPath] = useState<string | null>(null)
  const search = searchEntry.pathname === pathname ? searchEntry.value : ''
  const focused = focusedPath === pathname
  const searchRef = useRef<HTMLInputElement>(null)

  const apps = getAllowedWathiqApps(currentUser, tenant)
  const active = getActiveWathiqApp(pathname)
  const seen = new Set<string>()
  const pages: SearchDestination[] = [
    { name: 'التطبيقات الرئيسية', href: '/dashboard' },
    ...apps.flatMap(app => [
      { name: app.label, href: app.href },
      ...app.tabs.map(tab => ({ name: `${app.label} — ${tab.label}`, href: tab.href })),
      ...(app.subGroups?.flatMap(group =>
        group.tabs.map(tab => ({ name: `${app.label} — ${group.label} — ${tab.label}`, href: tab.href }))
      ) || []),
    ]),
  ].filter(page => {
    if (seen.has(page.href)) return false
    seen.add(page.href)
    return true
  })
  const normalized = search.trim().toLocaleLowerCase('ar-SA')
  const results = pages.filter(page => !normalized || page.name.toLocaleLowerCase('ar-SA').includes(normalized)).slice(0, 9)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
      }
      if (event.key === 'Escape') {
        setFocusedPath(null)
        searchRef.current?.blur()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <header className="wq-topbar">
      <div className="wq-topbar-trail">
        <Link href="/dashboard" prefetch={false} className="wq-topbar-home" aria-label="الصفحة الرئيسية">
          <Home size={19} />
        </Link>
        <ChevronLeft size={15} aria-hidden="true" />
        <span>{active?.label || 'الرئيسية'}</span>
      </div>
      <div className="wq-topbar-actions">
        <Link href="/dashboard" prefetch={false} className="wq-apps-trigger" aria-label="جميع التطبيقات">
          <LayoutGrid size={18} aria-hidden="true" />
          <span>التطبيقات</span>
        </Link>
        <form className="wq-global-search" role="search" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusedPath(null)
        }} onSubmit={event => {
          event.preventDefault()
          if (results[0]) router.push(results[0].href)
          setFocusedPath(null)
          searchRef.current?.blur()
        }}>
          <Search size={18} aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            value={search}
            onChange={event => setSearchEntry({ pathname, value: event.target.value })}
            onFocus={() => setFocusedPath(pathname)}
            placeholder="ابحث عن قسم أو عملية..."
            aria-label="البحث السريع في تطبيقات وثيق"
            autoComplete="off"
            aria-expanded={focused}
            aria-controls="wq-navigation-search-results"
          />
          <kbd className="wq-shortcut">Ctrl K</kbd>
          {focused && (
            <div id="wq-navigation-search-results" className="wq-search-results">
              <div className="wq-search-caption">انتقل مباشرة إلى</div>
              {results.length ? results.map(page => (
                <Link href={page.href} prefetch={false} key={page.href} onClick={() => setFocusedPath(null)}>
                  <Search size={14} aria-hidden="true" />
                  <span>{page.name}</span>
                  <ChevronLeft size={14} aria-hidden="true" />
                </Link>
              )) : <div className="wq-search-empty">لا توجد نتائج مطابقة</div>}
            </div>
          )}
        </form>
        <div className="wq-topbar-user" title={currentUser?.role || ''}>
          <span className="wq-user-avatar"><UserRound size={18} /></span>
          <span className="wq-user-details">
            <strong>{currentUser?.name || 'المستخدم'}</strong>
            <small>{currentUser?.role || 'مستخدم النظام'}</small>
          </span>
        </div>
      </div>
    </header>
  )
}
