import {
  BarChart3, Boxes, ClipboardCheck, FolderKanban, Landmark, FileText, Mail,
  PackageCheck, Settings2, ShieldCheck, Truck, UserRound,
  UsersRound, Wrench, type LucideIcon,
} from 'lucide-react'

/**
 * Single navigation registry shared by the home launcher, app rail and
 * contextual top tabs. Every href maps to an existing route.
 * Rendering a link is not authorization: proxy and API checks remain the
 * security boundary.
 */
export type AppTab = { label: string; href: string }
export type WathiqApp = {
  id: string
  label: string
  description: string
  href: string
  icon: LucideIcon
  tone: string
  permission: 'dashboard' | 'projects' | 'inventory' | 'qhse' | 'selfHr' | 'hr' |
    'finance' | 'fleet' | 'assets' | 'visits' | 'reports' | 'settings' | 'teams' | 'operations' | 'documents' | 'mail'
  tabs: AppTab[]
  subGroups?: { prefix: string; label: string; tabs: AppTab[] }[]
}

export const WATHIQ_APPS: WathiqApp[] = [
  {
    id: 'projects', label: 'إدارة المشاريع', description: 'لوحة المشاريع ودورة حياتها', href: '/projects/monitoring',
    icon: FolderKanban, tone: 'blue', permission: 'projects',
    tabs: [
      { label: 'لوحة المشاريع', href: '/projects/monitoring' },
      { label: 'مرحلة البدء', href: '/projects/initiation/projects' },
      { label: 'مرحلة التخطيط', href: '/projects/planning' },
      { label: 'مرحلة التنفيذ', href: '/projects/execution' },
      { label: 'مرحلة الإغلاق', href: '/projects/close' },
    ],
    subGroups: [
      { prefix: '/projects/planning', label: 'مرحلة التخطيط', tabs: [
        { label: 'مشاريع التخطيط', href: '/projects/planning' },
        { label: 'مخاطر المشاريع', href: '/projects/risks' },
        { label: 'العقود الإطارية', href: '/projects/framework' },
      ] },
      { prefix: '/projects/execution', label: 'مرحلة التنفيذ', tabs: [
        { label: 'مشاريع التنفيذ', href: '/projects/execution' },
        { label: 'المذكرات الميدانية', href: '/projects/field-memos' },
      ] },
      { prefix: '/projects/close', label: 'مرحلة الإغلاق', tabs: [
        { label: 'مشاريع الإغلاق', href: '/projects/close' },
        { label: 'الدروس المستفادة', href: '/projects/lessons' },
      ] },
    ],
  },
  {
    id: 'operations', label: 'العمليات والصيانة', description: 'تكليفات صيانة أصول العميل ومتابعتها', href: '/operations',
    icon: Wrench, tone: 'blue', permission: 'operations',
    tabs: [
      { label: 'أوامر العمل', href: '/operations' },
      { label: 'التخطيط', href: '/operations/planning' },
      { label: 'التنفيذ', href: '/operations/execution' },
      { label: 'الاستلام والإغلاق', href: '/operations/close' },
      { label: 'المستخلصات والمتابعة', href: '/operations/claims' },
    ],
  },
  {
    id: 'documents', label: 'الوثائق والاتصالات الإدارية', description: 'سجل الوثائق والمراسلات والربط بالمشاريع', href: '/documents',
    icon: FileText, tone: 'steel', permission: 'documents',
    tabs: [{ label: 'سجل الوثائق والمراسلات', href: '/documents' }],
  },
  {
    id: 'mail', label: 'البريد الإلكتروني', description: 'حسابات البريد وصندوق الوارد', href: '/mail',
    icon: Mail, tone: 'blue', permission: 'mail', tabs: [{ label: 'صندوق البريد', href: '/mail' }],
  },
  {
    id: 'teams', label: 'الفرق والمهام', description: 'فرق العمل والمهام وحمولة الفرق', href: '/projects/teams',
    icon: UsersRound, tone: 'cyan', permission: 'teams',
    tabs: [
      { label: 'إدارة الفرق والمهام', href: '/projects/teams' },
    ],
  },
  {
    id: 'finance', label: 'المالية والمحاسبة', description: 'الحسابات والتقارير', href: '/finance',
    icon: Landmark, tone: 'navy', permission: 'finance',
    tabs: [
      { label: 'الملخص المالي', href: '/finance' },
      { label: 'المبيعات', href: '/finance/invoices' },
      { label: 'المشتريات', href: '/finance/purchases' },
      { label: 'المصروفات', href: '/finance/expenses' },
      { label: 'الخزينة', href: '/finance/treasury' },
      { label: 'الحسابات العامة', href: '/finance/accounting' },
      { label: 'القوائم المالية', href: '/finance/statements' },
    ],
    subGroups: [
      { prefix: '/finance/invoices', label: 'المبيعات', tabs: [
        { label: 'نظرة عامة', href: '/finance/invoices' },
        { label: 'الفواتير', href: '/finance/invoices/list' },
        { label: 'العملاء', href: '/finance/invoices/clients' },
        { label: 'عروض الأسعار', href: '/finance/invoices/quotations' },
        { label: 'الإشعارات الدائنة', href: '/finance/invoices/credit-notes' },
      ] },
      { prefix: '/finance/purchases', label: 'المشتريات', tabs: [
        { label: 'نظرة عامة', href: '/finance/purchases' },
        { label: 'أوامر الشراء', href: '/finance/purchases/orders' },
        { label: 'الموردون', href: '/finance/purchases/vendors' },
        { label: 'فواتير الموردين', href: '/finance/purchases/invoices' },
        { label: 'مرتجعات الشراء', href: '/finance/purchases/returns' },
        { label: 'الإشعارات المدينة', href: '/finance/purchases/debitnotes' },
      ] },
      { prefix: '/finance/expenses', label: 'المصروفات', tabs: [
        { label: 'نظرة عامة', href: '/finance/expenses' },
        { label: 'سجل المصروفات', href: '/finance/expenses/list' },
        { label: 'المدفوعات', href: '/finance/expenses/payments' },
        { label: 'المقبوضات', href: '/finance/expenses/receipts' },
        { label: 'التحليل', href: '/finance/expenses/analysis' },
      ] },
      { prefix: '/finance/treasury', label: 'الخزينة', tabs: [
        { label: 'نظرة عامة', href: '/finance/treasury' },
        { label: 'الحسابات', href: '/finance/treasury/accounts' },
        { label: 'التحويلات', href: '/finance/treasury/transfers' },
        { label: 'العهد', href: '/finance/treasury/custody' },
      ] },
      { prefix: '/finance/accounting', label: 'الحسابات العامة', tabs: [
        { label: 'نظرة عامة', href: '/finance/accounting' },
        { label: 'دليل الحسابات', href: '/finance/accounting/chart' },
        { label: 'القيود اليومية', href: '/finance/accounting/journal' },
        { label: 'مراكز التكلفة', href: '/finance/accounting/cost-centers' },
        { label: 'الفترات المالية', href: '/finance/accounting/periods' },
        { label: 'المعايير', href: '/finance/accounting/standards' },
      ] },
    ],
  },
  {
    id: 'inventory', label: 'المستودعات', description: 'الأصناف وحركة المواد', href: '/inventory',
    icon: Boxes, tone: 'amber', permission: 'inventory',
    tabs: [
      { label: 'لوحة المستودعات', href: '/inventory' },
      { label: 'الأذون والأرصدة', href: '/inventory/materials' },
      { label: 'المستودعات والأصناف', href: '/inventory/warehouses' },
      { label: 'عهدة المشاريع', href: '/inventory/projects' },
      { label: 'دفتر الحركات', href: '/inventory/movements' },
      { label: 'مواد المشاريع', href: '/inventory/pmc' },
    ],
    subGroups: [
      { prefix: '/inventory/materials', label: 'الأذون والأرصدة', tabs: [
        { label: 'الرئيسية', href: '/inventory/materials' },
        { label: 'الأصناف', href: '/inventory/materials/items' },
        { label: 'استلام', href: '/inventory/materials/receive' },
        { label: 'صرف', href: '/inventory/materials/issue' },
        { label: 'تحويل', href: '/inventory/materials/transfer' },
      ] },
    ],
  },
  {
    id: 'hr', label: 'الموارد البشرية', description: 'الموظفون والرواتب', href: '/hr/dashboard',
    icon: UsersRound, tone: 'indigo', permission: 'hr',
    tabs: [
      { label: 'نظرة عامة', href: '/hr/dashboard' },
      { label: 'ملفات الموظفين', href: '/hr' },
      { label: 'الهيكل التنظيمي', href: '/hr/org' },
      { label: 'الحضور والغياب', href: '/hr/attendance' },
      { label: 'الإجازات', href: '/hr/leaves' },
      { label: 'الرواتب', href: '/hr/payroll' },
      { label: 'الوثائق', href: '/hr/documents' },
      { label: 'الوظائف', href: '/hr/jobs' },
      { label: 'الجزاءات', href: '/hr/disciplinary' },
    ],
  },
  {
    id: 'selfHr', label: 'الخدمة الذاتية', description: 'الحضور وطلباتي', href: '/my-hr',
    icon: UserRound, tone: 'violet', permission: 'selfHr',
    tabs: [
      { label: 'الرئيسية', href: '/my-hr' },
      { label: 'الحضور والانصراف', href: '/my-hr/attendance' },
      { label: 'الإجازات', href: '/my-hr/leaves' },
      { label: 'الرواتب', href: '/my-hr/payroll' },
      { label: 'الجزاءات', href: '/my-hr/disciplinary' },
    ],
  },
  {
    id: 'qhse', label: 'الجودة والسلامة', description: 'الجودة والبيئة والامتثال', href: '/qhse',
    icon: ShieldCheck, tone: 'emerald', permission: 'qhse',
    tabs: [
      { label: 'نظرة عامة', href: '/qhse' },
      { label: 'السلامة', href: '/qhse/safety' },
      { label: 'الجودة', href: '/qhse/quality' },
      { label: 'البيئة', href: '/qhse/environment' },
    ],
  },
  {
    id: 'visits', label: 'الزيارات الميدانية', description: 'الفحص والمتابعة', href: '/visits',
    icon: ClipboardCheck, tone: 'teal', permission: 'visits',
    tabs: [
      { label: 'سجل الزيارات', href: '/visits' },
    ],
  },
  {
    id: 'fleet', label: 'إدارة الأسطول', description: 'المركبات والصيانة', href: '/fleet',
    icon: Truck, tone: 'lime', permission: 'fleet',
    tabs: [
      { label: 'لوحة القيادة', href: '/fleet' },
      { label: 'سجل الأسطول', href: '/fleet/units' },
      { label: 'التخصيص', href: '/fleet/assignments' },
      { label: 'التشغيل اليومي', href: '/fleet/operator' },
      { label: 'الصيانة', href: '/fleet/maintenance' },
      { label: 'الوقود', href: '/fleet/fuel' },
      { label: 'الامتثال', href: '/fleet/compliance' },
    ],
  },
  {
    id: 'assets', label: 'الأصول الثابتة', description: 'الأصول والإهلاك', href: '/assets',
    icon: PackageCheck, tone: 'copper', permission: 'assets',
    tabs: [
      { label: 'سجل الأصول', href: '/assets' },
      { label: 'الإهلاك', href: '/assets/depreciation' },
      { label: 'الصيانة', href: '/assets/maintenance' },
      { label: 'الاستبعاد', href: '/assets/disposal' },
    ],
  },
  {
    id: 'reports', label: 'التقارير', description: 'تقارير وإحصاءات', href: '/reports',
    icon: BarChart3, tone: 'purple', permission: 'reports',
    tabs: [
      { label: 'مركز التقارير', href: '/reports' },
      { label: 'اللوحة التنفيذية', href: '/reports/executive' },
      { label: 'ربحية المشاريع', href: '/reports/project-profitability' },
      { label: 'المالية', href: '/reports/finance' },
      { label: 'المشاريع', href: '/reports/projects' },
      { label: 'المستودعات', href: '/reports/inventory' },
      { label: 'الموارد البشرية', href: '/reports/hr' },
      { label: 'الزيارات', href: '/reports/visits' },
      { label: 'الجودة والسلامة', href: '/reports/qhse' },
      { label: 'عبء العمل', href: '/reports/team-workload' },
    ],
  },
  {
    id: 'settings', label: 'الإعدادات', description: 'المستخدمون والتخصيص', href: '/settings',
    icon: Settings2, tone: 'steel', permission: 'settings',
    tabs: [
      { label: 'إعدادات النظام', href: '/settings' },
      { label: 'المستخدمون', href: '/settings/employees' },
      { label: 'الصلاحيات', href: '/settings/permissions' },
      { label: 'الملف الشخصي', href: '/settings/user' },
      { label: 'الطباعة', href: '/settings/print' },
    ],
  },
]

export function routeIncludes(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(href + '/')
}

export function getActiveWathiqApp(pathname: string): WathiqApp | undefined {
  // Both the Projects and Teams apps use /projects/* routes.
  // Compare the actual route match, not the landing URL's length.
  const matches = WATHIQ_APPS.map(app => {
    const prefix = routeIncludes(pathname, app.href) ? app.href :
      app.id === 'teams' && routeIncludes(pathname, '/projects/tasks') ? '/projects/tasks' :
      app.id === 'projects' && routeIncludes(pathname, '/projects') ? '/projects' :
      app.id === 'hr' && routeIncludes(pathname, '/hr') ? '/hr' :
      app.id === 'finance' && routeIncludes(pathname, '/finance') ? '/finance' : ''
    return { app, specificity: prefix.length }
  }).filter(item => item.specificity > 0)
  matches.sort((a, b) => b.specificity - a.specificity)
  return matches[0]?.app
}

export function getActiveTab(
  tabs: AppTab[],
  pathname: string,
  subGroups?: WathiqApp['subGroups'],
): AppTab | undefined {
  const exact = tabs.filter(tab => routeIncludes(pathname, tab.href))
    .sort((a, b) => b.href.length - a.href.length)[0]
  if (exact) return exact
  const group = subGroups?.find(group =>
    group.tabs.some(child => routeIncludes(pathname, child.href))
  )
  return tabs.find(tab => tab.href === group?.prefix)
}

export function getAllowedWathiqApps(
  user?: { permissions?: string[]; role?: string } | null,
  tenant?: { modules?: Record<string, boolean> } | null,
): WathiqApp[] {
  const permissions = user?.permissions || []
  const has = (permission: string) => permissions.includes(permission)
  const enabled = (module: string) => tenant?.modules?.[module] !== false
  const projects = (has('projects_view') || has('projects_edit')) && enabled('projects')
  const finance = has('finance') && enabled('finance')
  const hr = has('hr') || has('employees')
  const qhse = has('qhse') && enabled('qhse')

  const allowed: Record<WathiqApp['permission'], boolean> = {
    dashboard: has('dashboard'),
    projects,
    mail: enabled('mail') && (user?.role === 'مدير عام' || has('mail_use')),
    documents: enabled('documents') && (user?.role === 'مدير عام' || ['documents_view', 'documents_edit'].some(has)),
    operations: user?.role === 'مدير عام' || ['operations_view', 'operations_edit', 'finance'].some(has),
    teams: projects,
    inventory: has('inventory') && enabled('inventory'),
    qhse,
    selfHr: has('hr_self') || hr,
    hr,
    finance,
    fleet: (has('fleet') || has('assets') || has('hr_self')) && enabled('fleet'),
    assets: has('assets') && enabled('assets'),
    visits: permissions.some(p => p.startsWith('visits')) || projects || qhse,
    reports: has('reports'),
    settings: user?.role === 'مدير عام',
  }
  return WATHIQ_APPS.filter(app => allowed[app.permission])
}
