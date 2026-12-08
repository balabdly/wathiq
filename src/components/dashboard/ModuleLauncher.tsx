'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useStore } from '@/hooks/useStore'
import {
  Activity, BarChart3, Boxes, BriefcaseBusiness, ClipboardCheck, FileClock,
  FileText, FolderKanban, HardHat, Landmark, Package, ReceiptText,
  Settings2, ShieldCheck, ShoppingBag, Truck, UsersRound, Wallet,
} from 'lucide-react'
import type { ComponentType } from 'react'
import type { DashboardSections } from '@/lib/dashboard-sections'

type Tile = {
  key: string
  label: string
  detail: string
  href: string
  icon: ComponentType<{ size?: number; strokeWidth?: number }>
  tone: string
  visible: boolean
}

export default function ModuleLauncher({ sections }: { sections: DashboardSections | Partial<DashboardSections> }) {
  const { currentUser, tenant } = useStore()
  const perms: string[] = currentUser?.permissions || []
  const modules: Record<string, boolean> = (tenant as { modules?: Record<string, boolean> } | null)?.modules || {}

  const has = (permission: string) => perms.includes(permission)
  const enabled = (module: string) => modules[module] !== false
  const projects = (has('projects_view') || has('projects_edit')) && enabled('projects')
  const finance = has('finance') && enabled('finance')
  const purchases = (has('purchases') && enabled('purchases')) || finance
  const hr = has('hr') || has('employees')
  const selfHr = has('hr_self') || hr
  const visits = perms.some(p => p.startsWith('visits')) || projects || has('qhse')
  const fleet = (has('fleet') || has('assets') || has('hr_self')) && enabled('fleet')
  const isAdmin = currentUser?.role === 'مدير عام'

  // These are navigation links only; each destination retains its existing
  // authorization, data, forms and workflows.
  const tiles: Tile[] = [
    { key: 'projects', label: 'إدارة المشاريع', detail: 'متابعة المشاريع', href: '/projects/monitoring', icon: FolderKanban, tone: 'blue', visible: projects },
    { key: 'projectTeams', label: 'الفرق والمهام', detail: 'فرق العمل', href: '/projects/teams', icon: BriefcaseBusiness, tone: 'cyan', visible: projects },
    { key: 'visits', label: 'الزيارات الميدانية', detail: 'الفحص والمتابعة', href: '/visits', icon: ClipboardCheck, tone: 'teal', visible: visits },
    { key: 'qhse', label: 'الجودة والسلامة', detail: 'الامتثال والتحسين', href: '/qhse', icon: ShieldCheck, tone: 'emerald', visible: has('qhse') && enabled('qhse') },
    { key: 'hr', label: 'الموارد البشرية', detail: 'شؤون الموظفين', href: '/hr/dashboard', icon: UsersRound, tone: 'indigo', visible: hr },
    { key: 'myhr', label: 'الخدمة الذاتية', detail: 'حضوري وإجازاتي', href: '/my-hr', icon: FileClock, tone: 'violet', visible: selfHr },
    { key: 'inventory', label: 'المستودعات', detail: 'الأصناف والأرصدة', href: '/inventory', icon: Boxes, tone: 'amber', visible: has('inventory') && enabled('inventory') },
    { key: 'purchases', label: 'المشتريات', detail: 'الأوامر والموردون', href: '/finance/purchases', icon: ShoppingBag, tone: 'orange', visible: purchases },
    { key: 'finance', label: 'الإدارة المالية', detail: 'لوحة المالية', href: '/finance', icon: Landmark, tone: 'navy', visible: finance },
    { key: 'invoices', label: 'الفواتير', detail: 'المبيعات والتحصيل', href: '/finance/invoices', icon: ReceiptText, tone: 'sky', visible: finance },
    { key: 'expenses', label: 'المصروفات', detail: 'المصروفات والمدفوعات', href: '/finance/expenses', icon: Wallet, tone: 'rose', visible: finance },
    { key: 'accounting', label: 'الحسابات العامة', detail: 'القيود وشجرة الحسابات', href: '/finance/accounting', icon: FileText, tone: 'slate', visible: finance },
    { key: 'fleet', label: 'الأسطول', detail: 'المركبات والصيانة', href: '/fleet', icon: Truck, tone: 'lime', visible: fleet },
    { key: 'assets', label: 'الأصول الثابتة', detail: 'سجل الأصول', href: '/assets', icon: Package, tone: 'copper', visible: has('assets') && enabled('assets') },
    { key: 'reports', label: 'مركز التقارير', detail: 'المؤشرات والتحليلات', href: '/reports', icon: BarChart3, tone: 'purple', visible: has('reports') },
    { key: 'settings', label: 'الإعدادات', detail: 'المستخدمون والصلاحيات', href: '/settings', icon: Settings2, tone: 'steel', visible: isAdmin },
    { key: 'projectLifecycle', label: 'دورة حياة المشروع', detail: 'من البداية إلى الإغلاق', href: '/projects/initiation/projects', icon: Activity, tone: 'mint', visible: projects },
    { key: 'monitoring', label: 'تقارير المشاريع', detail: 'الأداء والإنجاز', href: '/reports/projects', icon: HardHat, tone: 'sand', visible: has('reports') && projects },
  ]
  // Navigation is always available even when the dashboard's optional quick-links
  // widget was hidden by an older saved customization. Permissions still apply.
  const [expandedOverride, setExpandedOverride] = useState<boolean | null>(null)
  const visibleTiles = tiles.filter(tile => tile.visible)
  const expanded = expandedOverride ?? sections.quickLinks !== false
  const displayedTiles = expanded ? visibleTiles : visibleTiles.slice(0, 6)
  if (!visibleTiles.length) return null

  return (
    <section className="wq-launcher" aria-labelledby="wq-launcher-title">
      <div className="wq-section-heading">
        <div>
          <span className="wq-section-eyebrow">مساحة العمل</span>
          <h2 id="wq-launcher-title">تطبيقات النظام</h2>
          <p>اذهب إلى أعمالك مباشرة دون انتظار تحميل الإحصاءات</p>
        </div>
        <span className="wq-section-count">{visibleTiles.length} قسم وخدمة</span>
      </div>
      <div id="wq-app-grid" className="wq-app-grid">
        {displayedTiles.map(tile => {
          const Icon = tile.icon
          return (
            <Link href={tile.href} prefetch={false} className="wq-app-tile" key={tile.key}>
              <span className={'wq-app-icon wq-tone-' + tile.tone} aria-hidden="true">
                <Icon size={27} strokeWidth={1.9} />
              </span>
              <span className="wq-app-name">{tile.label}</span>
              <span className="wq-app-detail">{tile.detail}</span>
            </Link>
          )
        })}
      </div>
      {visibleTiles.length > 6 && (
        <button
          type="button"
          className="wq-app-more"
          onClick={() => setExpandedOverride(!expanded)}
          aria-expanded={expanded}
          aria-controls="wq-app-grid"
        >
          {expanded ? 'عرض التطبيقات الأساسية فقط' : `عرض جميع التطبيقات (${visibleTiles.length})`}
        </button>
      )}
    </section>
  )
}
