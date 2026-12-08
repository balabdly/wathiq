'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { ChevronLeft, Home, LayoutGrid, LogOut, Search, UserRound } from 'lucide-react'
import { useStore } from '@/hooks/useStore'
import { signOut } from '@/lib/supabase'
import { getActiveWathiqApp, getAllowedWathiqApps } from '@/lib/app-navigation'

type SearchDestination = { name: string; href: string }

export default function Topbar() {
  const pathname = usePathname()
  const router = useRouter()
  const currentUser = useStore(state => state.currentUser)
  const tenant = useStore(state => state.tenant)
  const branches = useStore(state => state.branches)
  const activeBranch = useStore(state => state.activeBranch)
  const setActiveBranch = useStore(state => state.setActiveBranch)
  const reset = useStore(state => state.reset)
  const [searchEntry, setSearchEntry] = useState({ pathname: '', value: '' })
  const [focusedPath, setFocusedPath] = useState<string | null>(null)
  const [accountOpen, setAccountOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const accountRef = useRef<HTMLDivElement>(null)
  const accountButtonRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const search = searchEntry.pathname === pathname ? searchEntry.value : ''
  const focused = focusedPath === pathname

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
        setAccountOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!accountOpen) return
    function handleOutside(event: PointerEvent) {
      if (!accountRef.current?.contains(event.target as Node)) setAccountOpen(false)
    }
    document.addEventListener('pointerdown', handleOutside)
    return () => document.removeEventListener('pointerdown', handleOutside)
  }, [accountOpen])

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    setSignOutError('')
    try {
      const { error } = await signOut()
      if (error) throw error
      reset()
      setAccountOpen(false)
      router.replace('/login')
      router.refresh()
    } catch {
      setSignOutError('تعذر تسجيل الخروج. أعد المحاولة.')
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <header className="wq-topbar wq-fullwidth-topbar">
      <div className="wq-topbar-trail">
        <Link href="/dashboard" prefetch={false} className="wq-topbar-home" aria-label="الصفحة الرئيسية">
          <Home size={19} />
        </Link>
        <ChevronLeft size={15} aria-hidden="true" />
        <span>{active?.label || 'الرئيسية'}</span>
        {branches.length > 1 && (
          <select
            className="wq-branch-switcher"
            aria-label="اختيار فرع العمل"
            value={activeBranch?.id ?? ''}
            onChange={event => {
              const branch = branches.find(item => item.id === Number(event.target.value))
              if (branch) setActiveBranch(branch)
            }}
          >
            {!activeBranch && <option value="" disabled>اختر الفرع</option>}
            {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select>
        )}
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
        <div className="wq-account-menu" ref={accountRef}>
          <button
            ref={accountButtonRef}
            type="button"
            className="wq-account-trigger"
            onClick={() => {
              setAccountOpen(value => !value)
              setSignOutError('')
            }}
            title="حساب المستخدم"
            aria-label="حساب المستخدم وتسجيل الخروج"
            aria-expanded={accountOpen}
            aria-haspopup="menu"
            aria-controls={accountOpen ? 'wq-account-options' : undefined}
          >
            <UserRound size={21} strokeWidth={1.9} aria-hidden="true" />
          </button>
          {accountOpen && (
            <div id="wq-account-options" className="wq-account-popover" role="menu" aria-label="حساب المستخدم">
              <div className="wq-account-identity">
                <strong>{currentUser?.name || 'المستخدم'}</strong>
                <small>{currentUser?.role || 'مستخدم النظام'}</small>
              </div>
              <button type="button" className="wq-account-signout" role="menuitem"
                disabled={signingOut} onClick={handleSignOut}>
                <LogOut size={17} aria-hidden="true" />
                {signingOut ? 'جارٍ تسجيل الخروج...' : 'تسجيل الخروج'}
              </button>
              {signOutError && <p className="wq-account-error" role="alert">{signOutError}</p>}
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
