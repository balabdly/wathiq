'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { useMyHrEmployee } from '@/hooks/useMyHrEmployee'
import { getSelfServiceBlockReason } from '@/lib/hrSelfService'

export default function MyHrLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const { allowed, loading, hrEmployeeId, profile, currentUser } = useMyHrEmployee()
  const blockReason = getSelfServiceBlockReason(
    currentUser?.permissions,
    hrEmployeeId,
    currentUser?.role,
  )

  useEffect(() => {
    if (!loading && blockReason) {
      router.replace(`/unauthorized?reason=${blockReason}`)
    }
  }, [loading, blockReason, router])

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '80px' }}>
        <div style={{ width: '32px', height: '32px', border: '3px solid var(--border)', borderTopColor: '#1a56db', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      </div>
    )
  }

  if (!allowed || !hrEmployeeId) return null

  return (
    <div className="space-y-4 fade-in">
      <div>
        <h1 className="text-xl font-bold text-gray-800">الخدمة الذاتية</h1>
        <p className="text-gray-400 text-sm" style={{ marginTop: '2px' }}>
          مرحباً {profile?.name || 'بك'} — بياناتك الشخصية في الموارد البشرية
        </p>
      </div>

      {children}
    </div>
  )
}
