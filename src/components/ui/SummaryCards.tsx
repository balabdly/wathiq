import type { ReactNode } from 'react'
import Link from 'next/link'

type SummaryMetric = {
  label: string
  value: number | string | null | undefined
  unit?: string
  detail?: string
  tone?: 'warning' | 'danger'
  icon?: ReactNode
  href?: string
}

export default function SummaryCards({ metrics, busy }: { metrics: SummaryMetric[]; busy?: boolean }) {
  return (
    <ul className="wq-summary-grid" aria-label="ملخص المؤشرات" aria-busy={busy}>
      {metrics.map(({ label, value, unit, detail, tone, icon, href }) => {
        const body = (
          <>
            <span className="wq-summary-label">{label}</span>
            <span className="wq-summary-value">
              <bdi>{typeof value === 'number' ? value.toLocaleString('ar-SA', { maximumFractionDigits: 2 }) : value ?? '—'}</bdi>
              {value != null && unit && <span className="wq-summary-unit">{unit}</span>}
            </span>
            {detail && <span className="wq-summary-detail">{detail}</span>}
            {icon && <span className="wq-summary-icon" aria-hidden="true">{icon}</span>}
          </>
        )
        return (
          <li key={label} data-tone={tone} className="wq-summary-item">
            {href ? <Link className="wq-summary-card" href={href}>{body}</Link>
              : <div className="wq-summary-card">{body}</div>}
          </li>
        )
      })}
    </ul>
  )
}
