'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { Menu } from 'lucide-react'
import { useStore } from '@/hooks/useStore'
import { useAuthSync } from '@/hooks/usePWA'
import Sidebar from '@/components/layout/Sidebar'
import Topbar from '@/components/layout/Topbar'
import { AppDock, ModuleTabs } from '@/components/layout/AppShellNavigation'

function subscribeHydration(notify: () => void) {
  const unsubscribeStart = useStore.persist.onHydrate(notify)
  const unsubscribeFinish = useStore.persist.onFinishHydration(notify)
  return () => { unsubscribeStart(); unsubscribeFinish() }
}

function useStoreHydrated() {
  return useSyncExternalStore(
    subscribeHydration,
    () => useStore.persist.hasHydrated(),
    () => false,
  )
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { currentUser } = useStore()
  const hydrated = useStoreHydrated()
  const [drawerOpenedAt, setDrawerOpenedAt] = useState<string | null>(null)
  const drawerOpen = drawerOpenedAt === pathname

  useAuthSync()

  useEffect(() => {
    if (hydrated && !currentUser) router.push('/login')
  }, [hydrated, currentUser, router])

  useEffect(() => {
    if (!drawerOpen) return
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpenedAt(null)
    }
    document.addEventListener('keydown', onEscape)
    return () => document.removeEventListener('keydown', onEscape)
  }, [drawerOpen])

  if (!hydrated) {
    return (
      <div className="wq-loading">
        <div className="wq-loading-spinner" role="status" aria-label="جارٍ تحميل النظام" />
      </div>
    )
  }
  if (!currentUser) return null

  return (
    <div className="wq-shell">
      <a className="wq-skip-link" href="#main-content">تجاوز القائمة إلى المحتوى</a>
      <div className="wq-sidebar-desktop"><AppDock onOpenMenu={() => setDrawerOpenedAt(pathname)} /></div>

      <button
        type="button"
        className="wq-menu-btn"
        onClick={() => setDrawerOpenedAt(pathname)}
        aria-label="فتح قائمة الأقسام"
        aria-expanded={drawerOpen}
        aria-controls="wq-mobile-drawer"
      >
        <Menu size={22} />
      </button>

      {drawerOpen && (
        <>
          <button
            type="button"
            className="wq-mobile-overlay wq-legacy-overlay"
            onClick={() => setDrawerOpenedAt(null)}
            aria-label="إغلاق القائمة"
          />
          <aside id="wq-mobile-drawer" className="wq-mobile-drawer wq-legacy-drawer" aria-label="قائمة الأقسام">
            <Sidebar />
          </aside>
        </>
      )}

      <main className="wq-main" id="main-content" tabIndex={-1}>
        <Topbar />
        <ModuleTabs />
        <div className="wq-content">{children}</div>
      </main>
    </div>
  )
}
