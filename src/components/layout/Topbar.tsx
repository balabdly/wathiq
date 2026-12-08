'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { ChevronLeft, Home, Search, UserRound } from 'lucide-react'
import { useStore } from '@/hooks/useStore'

type Destination = { name: string; href: string; allowed: boolean }
const PAGES: { prefix: string; title: string }[] = [
  { prefix: '/projects', title: 'إدارة المشاريع' },
  { prefix: '/finance', title: 'المالية والمحاسبة' },
  { prefix: '/inventory', title: 'المستودعات' },
  { prefix: '/qhse', title: 'الجودة والسلامة' },
  { prefix: '/my-hr', title: 'الخدمة الذاتية' },
  { prefix: '/hr', title: 'الموارد البشرية' },
  { prefix: '/visits', title: 'الزيارات الميدانية' },
  { prefix: '/fleet', title: 'الأسطول' },
  { prefix: '/assets', title: 'الأصول الثابتة' },
  { prefix: '/reports', title: 'مركز التقارير' },
  { prefix: '/settings', title: 'الإعدادات' },
]

export default function Topbar() {
  const pathname = usePathname()
  const router = useRouter()
  const { currentUser, tenant } = useStore()
  const [searchEntry, setSearchEntry] = useState({ pathname: '', value: '' })
  const [focusedPath, setFocusedPath] = useState<string | null>(null)
  const search = searchEntry.pathname === pathname ? searchEntry.value : ''
  const focused = focusedPath === pathname
  const searchRef = useRef<HTMLInputElement>(null)
  const perms = currentUser?.permissions || []
  const modules: Record<string, boolean> = (tenant as { modules?: Record<string, boolean> } | null)?.modules || {}
  const has = (permission: string) => perms.includes(permission)
  const enabled = (module: string) => modules[module] !== false
  const projects = (has('projects_view') || has('projects_edit')) && enabled('projects')
  const finance = has('finance') && enabled('finance')
  const hr = has('hr') || has('employees')
  const isAdmin = currentUser?.role === 'مدير عام'
  const pages: Destination[] = [
    { name: 'لوحة التحكم', href: '/dashboard', allowed: has('dashboard') },
    { name: 'إدارة المشاريع', href: '/projects/monitoring', allowed: projects },
    { name: 'فرق المشاريع والمهام', href: '/projects/teams', allowed: projects },
    { name: 'الزيارات الميدانية', href: '/visits', allowed: perms.some(p => p.startsWith('visits')) || projects || has('qhse') },
    { name: 'الجودة والسلامة', href: '/qhse', allowed: has('qhse') && enabled('qhse') },
    { name: 'الموارد البشرية', href: '/hr/dashboard', allowed: hr },
    { name: 'الخدمة الذاتية', href: '/my-hr', allowed: has('hr_self') || hr },
    { name: 'المستودعات', href: '/inventory', allowed: has('inventory') && enabled('inventory') },
    { name: 'المشتريات', href: '/finance/purchases', allowed: (has('purchases') && enabled('purchases')) || finance },
    { name: 'المالية والمحاسبة', href: '/finance', allowed: finance },
    { name: 'الفواتير', href: '/finance/invoices', allowed: finance },
    { name: 'الحسابات العامة', href: '/finance/accounting', allowed: finance },
    { name: 'الأسطول', href: '/fleet', allowed: (has('fleet') || has('assets') || has('hr_self')) && enabled('fleet') },
    { name: 'الأصول الثابتة', href: '/assets', allowed: has('assets') && enabled('assets') },
    { name: 'التقارير', href: '/reports', allowed: has('reports') },
    { name: 'الإعدادات والصلاحيات', href: '/settings', allowed: isAdmin },
  ]
  const results = pages.filter(page =>
    page.allowed && (!search.trim() || page.name.includes(search.trim()))
  ).slice(0, 7)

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

  const pageTitle = pathname === '/dashboard'
    ? 'الرئيسية'
    : (PAGES.find(page => pathname.startsWith(page.prefix))?.title || 'مساحة العمل')

  return (
    <header className="wq-topbar">
      <div className="wq-topbar-trail">
        <Link href="/dashboard" className="wq-topbar-home" aria-label="الصفحة الرئيسية"><Home size={19} /></Link>
        <ChevronLeft size={15} aria-hidden="true" />
        <span>{pageTitle}</span>
      </div>

      <div className="wq-topbar-actions">
        <form className="wq-global-search" role="search" onBlur={e => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocusedPath(null)
        }} onSubmit={e => {
          e.preventDefault()
          if (results[0]) router.push(results[0].href)
          setFocusedPath(null)
        }}>
          <Search size={18} aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            value={search}
            onChange={e => setSearchEntry({ pathname, value: e.target.value })}
            onFocus={() => setFocusedPath(pathname)}
            placeholder="ابحث عن قسم أو عملية..."
            aria-label="البحث عن أقسام النظام"
            autoComplete="off"
            aria-expanded={focused}
            aria-controls="wq-navigation-search-results"
          />
          <kbd className="wq-shortcut">Ctrl K</kbd>
          {focused && (
            <div id="wq-navigation-search-results" className="wq-search-results">
              <div className="wq-search-caption">انتقل إلى</div>
              {results.length ? results.map(page => (
                <Link href={page.href} prefetch={false} key={page.href} onClick={() => setFocusedPath(null)}>
                  <Search size={14} />
                  <span>{page.name}</span>
                  <ChevronLeft size={14} />
                </Link>
              )) : <div className="wq-search-empty">لا توجد أقسام مطابقة</div>}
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
