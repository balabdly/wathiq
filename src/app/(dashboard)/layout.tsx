'use client'

import { useEffect, useState } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { Menu } from 'lucide-react'
import { useStore } from '@/hooks/useStore'
import { useAuthSync } from '@/hooks/usePWA'
import Sidebar from '@/components/layout/Sidebar'
import Topbar from '@/components/layout/Topbar'

function useStoreHydrated() {
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => {
    setHydrated(useStore.persist.hasHydrated())
    return useStore.persist.onFinishHydration(() => setHydrated(true))
  }, [])
  return hydrated
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const { currentUser } = useStore()
  const hydrated = useStoreHydrated()
  const [drawerOpen, setDrawerOpen] = useState(false)

  useAuthSync()

  useEffect(() => {
    if (hydrated && !currentUser) router.push('/login')
  }, [hydrated, currentUser, router])

  useEffect(() => { setDrawerOpen(false) }, [pathname])

  useEffect(() => {
    if (!drawerOpen) return
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false)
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
      <div className="wq-sidebar-desktop"><Sidebar /></div>

      <button
        type="button"
        className="wq-menu-btn"
        onClick={() => setDrawerOpen(true)}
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
            className="wq-mobile-overlay"
            onClick={() => setDrawerOpen(false)}
            aria-label="إغلاق القائمة"
          />
          <aside id="wq-mobile-drawer" className="wq-mobile-drawer" aria-label="قائمة الأقسام">
            <Sidebar />
          </aside>
        </>
      )}

      <main className="wq-main" id="main-content">
        <Topbar />
        <div className="wq-content">{children}</div>
      </main>
    </div>
  )
}
