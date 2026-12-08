'use client'

import Link from 'next/link'
import { useStore } from '@/hooks/useStore'
import { getAllowedWathiqApps } from '@/lib/app-navigation'

/**
 * First-level Odoo-style application launcher.
 * The icon represents a whole module, not each nested transaction.
 * Links render independently from asynchronous dashboard statistics.
 */
export default function ModuleLauncher() {
  const currentUser = useStore(state => state.currentUser)
  const tenant = useStore(state => state.tenant)
  const apps = getAllowedWathiqApps(currentUser, tenant)

  if (apps.length === 0) return null

  return (
    <section className="wq-launcher" aria-labelledby="wq-launcher-title">
      <div className="wq-section-heading">
        <div>
          <span className="wq-section-eyebrow">مساحة العمل</span>
          <h2 id="wq-launcher-title">التطبيقات الرئيسية</h2>
          <p>اختر القسم، وستجد وظائفه في التبويبات العلوية</p>
        </div>
        <span className="wq-section-count">{apps.length} تطبيق متاح</span>
      </div>
      <div className="wq-app-grid">
        {apps.map(app => {
          const Icon = app.icon
          return (
            <Link href={app.href} prefetch={false} className="wq-app-tile" key={app.id}>
              <span className={`wq-app-icon wq-tone-${app.tone}`} aria-hidden="true">
                <Icon size={28} strokeWidth={1.8} />
              </span>
              <span className="wq-app-name">{app.label}</span>
              <span className="wq-app-detail">{app.description}</span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
