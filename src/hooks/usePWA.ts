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

  useEffect(() => {
    syncUserCookie(currentUser)
  }, [currentUser?.id, currentUser?.role, currentUser?.permissions])

  useEffect(() => {
    if (!currentUser?.id) return

    async function syncFromDb() {
      const { data } = await supabase
        .from('employees')
        .select('permissions, role, hr_employee_id, is_tenant_owner')
        .eq('id', currentUser!.id)
        .single()

      if (!data) return

      setCurrentUser({
        ...currentUser!,
        permissions: data.permissions || [],
        role: data.role,
        hr_employee_id: data.hr_employee_id ?? undefined,
        is_tenant_owner: data.is_tenant_owner ?? undefined,
      } as typeof currentUser)
    }

    syncFromDb()

    const channel = supabase
      .channel(`auth_sync_${currentUser.id}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'employees',
        filter: `id=eq.${currentUser.id}`,
      }, (payload) => {
        const updated = payload.new as {
          permissions?: string[]
          role?: string
          hr_employee_id?: number | null
          is_tenant_owner?: boolean | null
        }
        setCurrentUser({
          ...currentUser!,
          permissions: updated.permissions || [],
          role: updated.role || currentUser!.role,
          hr_employee_id: updated.hr_employee_id ?? undefined,
          is_tenant_owner: updated.is_tenant_owner ?? undefined,
        } as typeof currentUser)
      })
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [currentUser?.id, setCurrentUser])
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
