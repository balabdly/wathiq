'use client'

import Link from 'next/link'
import { useStore } from '@/hooks/useStore'
import {
  Activity, BarChart3, Boxes, BriefcaseBusiness, ClipboardCheck, FileClock,
  FileText, FolderKanban, HardHat, Landmark, Package, ReceiptText,
  Settings2, ShieldCheck, ShoppingBag, Truck, UsersRound, Wallet,
} from 'lucide-react'
import type { ComponentType } from 'react'
import type { DashboardSections, DashboardSectionKey } from '@/lib/dashboard-sections'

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
  const show = (key: DashboardSectionKey) => sections[key] !== false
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
    { key: 'projects', label: 'إدارة المشاريع', detail: 'متابعة المشاريع', href: '/projects/monitoring', icon: FolderKanban, tone: 'blue', visible: projects && show('projects') },
    { key: 'projectTeams', label: 'الفرق والمهام', detail: 'فرق العمل', href: '/projects/teams', icon: BriefcaseBusiness, tone: 'cyan', visible: projects && show('projects') },
    { key: 'visits', label: 'الزيارات الميدانية', detail: 'الفحص والمتابعة', href: '/visits', icon: ClipboardCheck, tone: 'teal', visible: visits && show('visits') },
    { key: 'qhse', label: 'الجودة والسلامة', detail: 'الامتثال والتحسين', href: '/qhse', icon: ShieldCheck, tone: 'emerald', visible: has('qhse') && enabled('qhse') && show('qhse') },
    { key: 'hr', label: 'الموارد البشرية', detail: 'شؤون الموظفين', href: '/hr/dashboard', icon: UsersRound, tone: 'indigo', visible: hr && show('hr') },
    { key: 'myhr', label: 'الخدمة الذاتية', detail: 'حضوري وإجازاتي', href: '/my-hr', icon: FileClock, tone: 'violet', visible: selfHr && show('hr') },
    { key: 'inventory', label: 'المستودعات', detail: 'الأصناف والأرصدة', href: '/inventory', icon: Boxes, tone: 'amber', visible: has('inventory') && enabled('inventory') && show('inventory') },
    { key: 'purchases', label: 'المشتريات', detail: 'الأوامر والموردون', href: '/finance/purchases', icon: ShoppingBag, tone: 'orange', visible: purchases && show('purchases') },
    { key: 'finance', label: 'الإدارة المالية', detail: 'لوحة المالية', href: '/finance', icon: Landmark, tone: 'navy', visible: finance && show('finance') },
    { key: 'invoices', label: 'الفواتير', detail: 'المبيعات والتحصيل', href: '/finance/invoices', icon: ReceiptText, tone: 'sky', visible: finance && show('finance') },
    { key: 'expenses', label: 'المصروفات', detail: 'المصروفات والمدفوعات', href: '/finance/expenses', icon: Wallet, tone: 'rose', visible: finance && show('finance') },
    { key: 'accounting', label: 'الحسابات العامة', detail: 'القيود وشجرة الحسابات', href: '/finance/accounting', icon: FileText, tone: 'slate', visible: finance && show('finance') },
    { key: 'fleet', label: 'الأسطول', detail: 'المركبات والصيانة', href: '/fleet', icon: Truck, tone: 'lime', visible: fleet && show('fleet') },
    { key: 'assets', label: 'الأصول الثابتة', detail: 'سجل الأصول', href: '/assets', icon: Package, tone: 'copper', visible: has('assets') && enabled('assets') && show('assets') },
    { key: 'reports', label: 'مركز التقارير', detail: 'المؤشرات والتحليلات', href: '/reports', icon: BarChart3, tone: 'purple', visible: has('reports') && show('reports') },
    { key: 'settings', label: 'الإعدادات', detail: 'المستخدمون والصلاحيات', href: '/settings', icon: Settings2, tone: 'steel', visible: isAdmin },
    { key: 'projectLifecycle', label: 'دورة حياة المشروع', detail: 'من البداية إلى الإغلاق', href: '/projects/initiation/projects', icon: Activity, tone: 'mint', visible: projects && show('projects') },
    { key: 'monitoring', label: 'تقارير المشاريع', detail: 'الأداء والإنجاز', href: '/reports/projects', icon: HardHat, tone: 'sand', visible: has('reports') && projects && show('reports') && show('projects') },
  ]
  const visibleTiles = tiles.filter(tile => tile.visible)
  if (!visibleTiles.length) return null

  return (
    <section className="wq-launcher" aria-labelledby="wq-launcher-title">
      <div className="wq-section-heading">
        <div>
          <span className="wq-section-eyebrow">مساحة العمل</span>
          <h2 id="wq-launcher-title">تطبيقات النظام</h2>
          <p>جميع الأقسام في مكان واحد، وفق الصلاحيات الممنوحة لك</p>
        </div>
        <span className="wq-section-count">{visibleTiles.length} قسم وخدمة</span>
      </div>
      <div className="wq-app-grid">
        {visibleTiles.map(tile => {
          const Icon = tile.icon
          return (
            <Link href={tile.href} className="wq-app-tile" key={tile.key}>
              <span className={'wq-app-icon wq-tone-' + tile.tone} aria-hidden="true">
                <Icon size={27} strokeWidth={1.9} />
              </span>
              <span className="wq-app-name">{tile.label}</span>
              <span className="wq-app-detail">{tile.detail}</span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
