import {
  BarChart3, Boxes, ClipboardCheck, FolderKanban, Landmark, FileText,
  PackageCheck, Settings2, ShieldCheck, ShoppingCart, Store, Truck, UserRound,
  UsersRound, Wrench, type LucideIcon,
} from 'lucide-react'

/**
 * Single navigation registry shared by the home launcher, app rail and
 * contextual top tabs. Every href maps to an existing route.
 * Rendering a link is not authorization: proxy and API checks remain the
 * security boundary.
 */
export type AppTab = { label: string; href: string; destination?: string; permission?: string }
export type WathiqApp = {
  id: string
  label: string
  description: string
  href: string
  icon: LucideIcon
  tone: string
  permission: 'dashboard' | 'projects' | 'inventory' | 'qhse' | 'selfHr' | 'hr' |
    'finance' | 'fleet' | 'assets' | 'visits' | 'reports' | 'settings' | 'teams' | 'operations' | 'documents'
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
      { label: 'الخدمات الثابتة والتغطية', href: '/operations/services' },
      { label: 'التخطيط', href: '/operations/planning' },
      { label: 'التنفيذ', href: '/operations/execution' },
      { label: 'الاستلام والإغلاق', href: '/operations/close' },
      { label: 'الكشوف والاعتمادات', href: '/operations/review' },
      { label: 'المستخلصات والتحصيل', href: '/operations/claims' },
      { label: 'الربحية', href: '/operations/profitability', permission: 'finance' },
    ],
  },
  {
    id: 'documents', label: 'المراسلات', description: 'سجل الوثائق والمراسلات والربط بالمشاريع', href: '/documents',
    icon: FileText, tone: 'steel', permission: 'documents',
    tabs: [
      { label: 'الصادر', href: '/documents' },
      { label: 'الوارد', href: '/documents/incoming' },
      { label: 'ملفات المواضيع', href: '/documents/topics' },
      { label: 'السجل الرسمي', href: '/documents/register' },
      { label: 'قوالب الخطابات والترقيم', href: '/documents/templates' },
    ],
  },
  {
    id: 'teams', label: 'الفرق والمهام', description: 'فرق العمل والمهام وحمولة الفرق', href: '/projects/teams',
    icon: UsersRound, tone: 'cyan', permission: 'teams',
    tabs: [
      { label: 'إدارة الفرق والمهام', href: '/projects/teams' },
    ],
  },
  {
    id: 'sales', label: 'المبيعات', description: 'العملاء وعروض الأسعار وفواتير المبيعات', href: '/finance/invoices',
    icon: Store, tone: 'emerald', permission: 'finance',
    tabs: [
      { label: 'العملاء', href: '/finance/invoices/clients' },
      { label: 'عقود العملاء', href: '/finance/invoices/contracts' },
      { label: 'عروض الأسعار', href: '/finance/invoices/quotations' },
      { label: 'المستخلصات المعتمدة', href: '/finance/invoices/extracts' },
      { label: 'فواتير العملاء', href: '/finance/invoices/list' },
      { label: 'الإشعارات الدائنة', href: '/finance/invoices/credit-notes' },
    ],
  },
  {
    id: 'purchases', label: 'المشتريات', description: 'الموردون وأوامر الشراء والفواتير', href: '/finance/purchases',
    icon: ShoppingCart, tone: 'orange', permission: 'finance',
    tabs: [
      { label: 'الموردون', href: '/finance/purchases/vendors' },
      { label: 'أوامر الشراء', href: '/finance/purchases/orders' },
      { label: 'فواتير الموردين', href: '/finance/purchases/invoices' },
      { label: 'مرتجعات الشراء', href: '/finance/purchases/returns' },
      { label: 'الإشعارات المدينة', href: '/finance/purchases/debitnotes' },
    ],
  },
  {
    id: 'finance', label: 'المالية والمحاسبة', description: 'الحسابات والتقارير', href: '/finance',
    icon: Landmark, tone: 'navy', permission: 'finance',
    tabs: [
      { label: 'الملخص المالي', href: '/finance' },
      { label: 'المصروفات', href: '/finance/expenses', destination: '/finance/expenses/list' },
      { label: 'الخزينة', href: '/finance/treasury', destination: '/finance/treasury/accounts' },
      { label: 'الحسابات العامة', href: '/finance/accounting', destination: '/finance/accounting/chart' },
      { label: 'القوائم المالية', href: '/finance/statements' },
    ],
    subGroups: [
      { prefix: '/finance/expenses', label: 'المصروفات', tabs: [
        { label: 'سجل المصروفات', href: '/finance/expenses/list' },
        { label: 'المدفوعات', href: '/finance/expenses/payments' },
        { label: 'المقبوضات', href: '/finance/expenses/receipts' },
        { label: 'التحليل', href: '/finance/expenses/analysis' },
      ] },
      { prefix: '/finance/treasury', label: 'الخزينة', tabs: [
        { label: 'الحسابات', href: '/finance/treasury/accounts' },
        { label: 'التحويلات', href: '/finance/treasury/transfers' },
        { label: 'العهد', href: '/finance/treasury/custody' },
      ] },
      { prefix: '/finance/accounting', label: 'الحسابات العامة', tabs: [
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
      { label: 'الأذون والأرصدة', href: '/inventory/materials', destination: '/inventory/materials/items' },
      { label: 'المستودعات والأصناف', href: '/inventory/warehouses' },
      { label: 'عهدة المشاريع', href: '/inventory/projects' },
      { label: 'دفتر الحركات', href: '/inventory/movements' },
      { label: 'مواد المشاريع', href: '/inventory/pmc' },
    ],
    subGroups: [
      { prefix: '/inventory/materials', label: 'الأذون والأرصدة', tabs: [
        { label: 'الأرصدة', href: '/inventory/materials/items' },
        { label: 'أذون الاستلام', href: '/inventory/materials/receive' },
        { label: 'أذون الصرف', href: '/inventory/materials/issue' },
        { label: 'التحويل والاستعارة', href: '/inventory/materials/transfer' },
      ] },
    ],
  },
  {
    id: 'hr', label: 'الموارد البشرية', description: 'الموظفون والرواتب', href: '/hr/dashboard',
    icon: UsersRound, tone: 'indigo', permission: 'hr',
    tabs: [
      { label: 'نظرة عامة', href: '/hr/dashboard' },
      { label: 'التوظيف والانضمام', href: '/hr/recruitment' },
      { label: 'شؤون الموظفين', href: '/hr' },
      { label: 'الهيكل التنظيمي', href: '/hr/org' },
      { label: 'الحضور والإجازات', href: '/hr/attendance' },
      { label: 'الرواتب والتعويضات', href: '/hr/payroll' },
      { label: 'الوثائق والامتثال', href: '/hr/documents' },
      { label: 'التقارير والإحصائيات', href: '/hr/reports', permission: 'reports' },
    ],
    subGroups: [
      { prefix: '/hr', label: 'شؤون الموظفين', tabs: [
        { label: 'ملفات الموظفين', href: '/hr' },
        { label: 'الجزاءات', href: '/hr/disciplinary' },
        { label: 'إنهاء الخدمة', href: '/hr/terminations' },
      ] },
      { prefix: '/hr/attendance', label: 'الحضور والإجازات', tabs: [
        { label: 'الحضور والغياب', href: '/hr/attendance' },
        { label: 'الإجازات والاعتمادات', href: '/hr/leaves' },
      ] },
    ],
  },
  {
    id: 'selfHr', label: 'الخدمة الذاتية', description: 'الحضور وطلباتي', href: '/my-hr',
    icon: UserRound, tone: 'violet', permission: 'selfHr',
    tabs: [
      { label: 'الرئيسية', href: '/my-hr' },
      { label: 'الحضور والإجازات', href: '/my-hr/attendance' },
      { label: 'كشوف الرواتب', href: '/my-hr/payroll' },
      { label: 'الجزاءات', href: '/my-hr/disciplinary' },
    ],
    subGroups: [
      { prefix: '/my-hr/attendance', label: 'الحضور والإجازات', tabs: [
        { label: 'الحضور والانصراف', href: '/my-hr/attendance' },
        { label: 'الإجازات', href: '/my-hr/leaves' },
      ] },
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
  const matches = tabs.map(tab => {
    const group = subGroups?.find(group => group.prefix === tab.href)
    const childRoutes = group?.tabs.map(child => child.href) ?? []
    const specificity = Math.max(0, ...[tab.href, ...childRoutes].map(href =>
      routeIncludes(pathname, href) ? href.length : 0
    ))
    return { tab, specificity }
  })
  return matches.filter(match => match.specificity > 0)
    .sort((a, b) => b.specificity - a.specificity)[0]?.tab
}

export function canSeeAppTab(tab: AppTab, user?: { permissions?: string[]; role?: string } | null) {
  return !tab.permission || user?.role === 'مدير عام' || !!user?.permissions?.includes(tab.permission)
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
  const attendanceOnly = !hr && (has('attendance_view') || has('attendance_edit'))
  return WATHIQ_APPS.flatMap(app => {
    if (allowed[app.permission]) return [app]
    if (attendanceOnly && app.id === 'hr') return [{
      ...app, href:'/hr/attendance', description:'مراجعة سجلات الحضور والانصراف',
      tabs:[{label:'الحضور والانصراف',href:'/hr/attendance'}], subGroups:undefined,
    }]
    return []
  })
}
