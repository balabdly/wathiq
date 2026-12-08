'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { useStore } from '@/hooks/useStore'
import { useAuthSync } from '@/hooks/usePWA'
import Topbar from '@/components/layout/Topbar'
import { ModuleTabs } from '@/components/layout/AppShellNavigation'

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

/** Full-width application shell. All module navigation stays in the top tabs
 * and the home launcher; no hidden drawer, sidebar, or redundant app dock. */
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const currentUser = useStore(state => state.currentUser)
  const hydrated = useStoreHydrated()

  useAuthSync()

  useEffect(() => {
    if (hydrated && !currentUser) router.replace('/login')
  }, [hydrated, currentUser, router])

  if (!hydrated) {
    return (
      <div className="wq-loading">
        <div className="wq-loading-spinner" role="status" aria-label="جارٍ تحميل النظام" />
      </div>
    )
  }
  if (!currentUser) return null

  return (
    <div className="wq-shell wq-no-sidebar-shell">
      <a className="wq-skip-link" href="#main-content">تجاوز التنقل إلى المحتوى</a>
      <main className="wq-main" id="main-content" tabIndex={-1}>
        <Topbar />
        <ModuleTabs />
        <div className="wq-content">{children}</div>
      </main>
    </div>
  )
}
