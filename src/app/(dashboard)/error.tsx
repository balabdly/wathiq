'use client'

import Link from 'next/link'
import { useEffect } from 'react'
import { AlertTriangle, House, RotateCcw } from 'lucide-react'

/**
 * Failure-isolated dashboard boundary. Error contents, stack traces, and backend
 * details are never rendered into user-facing HTML.
 */
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[wathiq/dashboard] Unexpected page error', error.digest || 'no-digest')
  }, [error])

  return (
    <section role="alert" className="wq-error-state" aria-labelledby="wq-error-title">
      <AlertTriangle size={44} strokeWidth={1.7} color="#dc7d34" aria-hidden="true" />
      <h1 id="wq-error-title">تعذر عرض هذه الصفحة</h1>
      <p>حدث خطأ غير متوقع أثناء تحميل القسم. لم تُعرض تفاصيل تقنية أو بيانات حساسة. يمكنك إعادة المحاولة أو الرجوع للوحة التحكم.</p>
      <div className="wq-error-state-actions">
        <button type="button" onClick={reset}><RotateCcw size={17} /> إعادة المحاولة</button>
        <Link href="/dashboard"><House size={17} /> لوحة التحكم</Link>
      </div>
    </section>
  )
}
