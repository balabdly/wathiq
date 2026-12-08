'use client'

import ModuleLauncher from '@/components/dashboard/ModuleLauncher'

/**
 * Homepage is an application switcher only.
 * Operational KPIs, financial summaries, alerts, and settings live inside
 * their corresponding modules, not in the first-level application launcher.
 *
 * No dashboard statistics are fetched here: the app icons remain immediately
 * interactive even if an individual business module is slow.
 */
export default function DashboardPage() {
  return (
    <div className="wq-dashboard wq-apps-only-home">
      <ModuleLauncher />
    </div>
  )
}
