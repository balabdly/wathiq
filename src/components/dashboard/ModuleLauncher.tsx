'use client'

import { useEffect } from 'react'
import IntentLink from '@/components/layout/IntentLink'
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

  const hasApps = apps.length > 0
  useEffect(() => {
    const start = performance.getEntriesByName('wathiq:login-start', 'mark').at(-1)
    if (!hasApps || !start) return
    performance.measure('wathiq:login-to-launcher', { start: start.startTime })
    const navigation = performance.getEntriesByName('wathiq:login-dashboard-navigation', 'mark').at(-1)
    if (navigation) performance.measure('wathiq:login-dashboard-render', { start: navigation.startTime })
    performance.clearMarks('wathiq:login-start')
    performance.clearMarks('wathiq:login-dashboard-navigation')
  }, [hasApps])

  if (!hasApps) return null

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
            <IntentLink href={app.href} className="wq-app-tile" key={app.id}>
              <span className={`wq-app-icon wq-tone-${app.tone}`} aria-hidden="true">
                <Icon size={34} strokeWidth={1.9} />
              </span>
              <span className="wq-app-name">{app.label}</span>
              <span className="wq-app-detail">{app.description}</span>
            </IntentLink>
          )
        })}
      </div>
    </section>
  )
}
