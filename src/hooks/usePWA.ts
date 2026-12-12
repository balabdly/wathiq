import { useEffect } from 'react'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import { syncUserCookie } from '@/lib/authCookie'

export function usePWA() {
  useAuthSyncInternal()

  // تسجيل Service Worker
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }
  }, [])
}

export function useAuthSync() {
  useAuthSyncInternal()
}

function useAuthSyncInternal() {
  const { currentUser, setCurrentUser } = useStore()

  const userId = currentUser?.id

  useEffect(() => {
    syncUserCookie(currentUser)
  }, [currentUser])

  useEffect(() => {
    if (!userId) return
    let active = true

    async function syncFromDb() {
      const { data } = await supabase
        .from('employees')
        .select('permissions, role, hr_employee_id, is_tenant_owner')
        .eq('id', userId)
        .single()

      const latestUser = useStore.getState().currentUser
      if (!active || !data || !latestUser || latestUser.id !== userId) return

      setCurrentUser({
        ...latestUser,
        permissions: data.permissions || [],
        role: data.role,
        hr_employee_id: data.hr_employee_id ?? undefined,
        is_tenant_owner: data.is_tenant_owner ?? undefined,
      })
    }

    syncFromDb()

    const channel = supabase
      .channel(`auth_sync_${userId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'employees',
        filter: `id=eq.${userId}`,
      }, (payload) => {
        const updated = payload.new as {
          permissions?: string[]
          role?: string
          hr_employee_id?: number | null
          is_tenant_owner?: boolean | null
        }
        const latestUser = useStore.getState().currentUser
        if (!active || latestUser?.id !== userId) return
        setCurrentUser({
          ...latestUser,
          permissions: updated.permissions || [],
          role: updated.role || latestUser.role,
          hr_employee_id: updated.hr_employee_id ?? undefined,
          is_tenant_owner: updated.is_tenant_owner ?? undefined,
        })
      })
      .subscribe()

    return () => {
      active = false
      void supabase.removeChannel(channel)
    }
  }, [userId, setCurrentUser])
}

// ── Hook لعرض زر "تثبيت التطبيق" ──
type InstallPromptEvent = Event & {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export function usePWAInstall() {
  useEffect(() => {
    let deferredPrompt: InstallPromptEvent | null = null
    const installBtn = document.getElementById('pwa-install-btn')

    function handlePrompt(event: Event) {
      if (!('prompt' in event) || typeof event.prompt !== 'function' || !('userChoice' in event)) return
      event.preventDefault()
      deferredPrompt = event as InstallPromptEvent
      if (installBtn) installBtn.style.display = 'flex'
    }

    async function handleInstall() {
      const event = deferredPrompt
      if (!event) return
      deferredPrompt = null
      await event.prompt()
      const { outcome } = await event.userChoice
      if (outcome === 'accepted' && installBtn) installBtn.style.display = 'none'
    }

    window.addEventListener('beforeinstallprompt', handlePrompt)
    installBtn?.addEventListener('click', handleInstall)
    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt)
      installBtn?.removeEventListener('click', handleInstall)
    }
  }, [])
}
