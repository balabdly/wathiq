// ══════════════════════════════════════
// العضيد — Aladeed ERP Types
// ══════════════════════════════════════

export type UserRole =
  | 'مدير عام'
  | 'مدير مشروع'
  | 'مدير الموارد البشرية'
  | 'مهندس جودة'
  | 'مهندس سلامة'
  | 'مشرف كهربائي'
  | 'مهندس مدني'
  | 'أمين مستودع'
  | string

export type ProjectType = '801' | '802' | '441' | '442' | '805' | '405' | 'O&M' | string

export type ProjectStatus =
  | 'تحت التخطيط'
  | 'قيد التنفيذ'
  | 'قيد الإغلاق'
  | 'مكتمل'
  | 'متأخر'
  | 'موقوف'
  | 'ملغي'

export type WorkflowType = 'FULL_SEC' | 'O&M_WITH_WO' | 'O&M_PRE_WO'
export type BillingModel = 'FULL_100' | 'SPLIT_50_50'
export type WoSource = 'UDS' | 'SAP' | 'VERBAL'
export type PmoPhase =
  | '1_RECEIPT' | '2_PREP' | '3_EXEC' | '4_MEASURE' | '5_CLOSE'
  | 'O&M_OPEN' | 'O&M_EXEC' | 'O&M_CLOSED'

export type VisitType = 'جودة' | 'سلامة' | 'كهربائية' | 'ميدانية' | 'بيئة' | 'متابعة'
export type LedgerType = 'توريد' | 'صرف' | 'إرجاع للكهرباء' | 'نقل مخزني'

// ── الشركة / المستأجر ──
export interface Tenant {
  id: string
  name: string
  name_en?: string
  logo_url?: string
  phone?: string
  email?: string
  address?: string
  cr_number?: string
  sec_contractor_id?: string
  footer_text?: string
  plan: 'basic' | 'pro'
  is_active: boolean
  max_users?: number
  maintenance_mode?: boolean
  maintenance_message?: string | null
  expires_at?: string | null
  display_settings?: { projectsView?: string }
  modules?: Record<string, boolean>
  created_at: string
}

// ── الموظف ──
export interface Employee {
  id: number
  tenant_id: string
  branch_id?: number
  code?: string
  name: string
  role: UserRole
  username: string
  phone?: string
  email?: string
  permissions: string[]
  is_active: boolean
  hr_employee_id?: number
  is_tenant_owner?: boolean
  last_login_at?: string
  created_at: string
}

// ── الفرع ──
export interface Branch {
  id: number
  tenant_id: string
  name: string
  location?: string
  description?: string
  color: string
  created_at: string
}

// ── المشروع ──
export interface Project {
  id: number
  tenant_id: string
  branch_id: number
  code?: string
  name: string
  type?: ProjectType
  status: ProjectStatus
  progress: number
  engineer?: string
  team_id?: number | null
  lead_id?: number | null
  client_id?: number        // ربط بـ finance_clients
  client_name?: string      // اسم العميل (cached)
  value?: number
  client?: string
  estimated_value?: number
  actual_value?: number
  start_date?: string
  end_date?: string
  location?: string
  description?: string
  notes?: string
  workflow_type?: WorkflowType
  billing_model?: BillingModel
  pmo_phase?: PmoPhase
  wo_number?: string
  wo_source?: WoSource
  sec_contract_no?: string
  customer_contract_id?: number | null
  field_memo_id?: number
  stages?: ProjectStage[]
  attachments?: Attachment[]
  timeline?: TimelineEntry[]
  history?: string[]
  cancellation_reason?: string | null
  cancelled_at?: string | null
  created_at: string
  updated_at: string
}

export interface ProjectStage {
  id: string
  done: boolean
  note?: string
  attach?: string
  attachments?: Attachment[]
  startedAt?: string
  completedAt?: string
}

// ── الزيارة ──
export interface Visit {
  id: number
  tenant_id: string
  branch_id: number
  project_id?: number
  location?: string
  type: VisitType
  date: string
  engineer: string
  status: string
  specs: 'مطابق' | 'غير مطابق'
  entry_type?: string
  severity?: string | null
  lifecycle?: string
  ncr_no?: string
  responsible_id?: number | null
  responsible_name?: string
  rejection_count?: number
  checklist?: { no: number | string; item: string; result: string }[]
  general_notes?: string
  supervisor_name?: string
  work_order_source?: string
  work_order_receiver?: string
  correction_notes?: string
  correction_date?: string
  correction_files?: Attachment[]
  approval_notes?: string
  latitude?: number | string | null
  longitude?: number | string | null
  corrective?: string
  notes?: string
  attachments?: Attachment[]
  resolved_report?: string
  resolved_date?: string
  resolved_by?: string
  resolved_files?: Attachment[]
  created_at: string
}

export interface QhseCertificate {
  id: number
  title: string
  expiry_date: string
  cert_number?: string
  holder_name?: string
}

export interface VisitCorrection {
  id: number
  visit_id: number
  attempt_no: number
  corrected_by_name?: string
  correction_notes?: string
  correction_files?: { name: string; data: string }[]
  review_status: string
  reviewed_by_name?: string
  rejection_reason?: string
  approval_notes?: string
}

// ── المستودع ──
export interface Warehouse {
  id: number
  tenant_id: string
  branch_id: number
  name: string
  type?: 'SEC' | 'خاص' | 'مختلط'
  stock_type?: 'SEC' | 'خاص' | 'مختلط'
  capacity?: string
  location?: string
  created_at: string
}

// ── المادة ──
export interface Material {
  id: number
  tenant_id: string
  branch_id: number
  warehouse_id: number
  sku?: string
  catalog_no: string
  sec_number?: string
  name: string
  unit: string
  qty: number
  reorder: number
  source?: 'كهرباء' | 'خاص'
  notes?: string
  location?: string
  created_at: string
  updated_at: string
}

// ── حركة المخزون ──
export interface StockLedger {
  id: number
  tenant_id: string
  branch_id: number
  doc_code?: string
  clearance_no?: string
  vendor_name?: string
  type: LedgerType
  mat_name: string
  unit: string
  qty: number
  wh_name: string
  project_name?: string
  dispatch_note?: string
  client_name?: string
  qty_before?: number
  qty_after?: number
  created_at: string
}

// ── المشتريات ──
export interface Purchase {
  id: number
  tenant_id: string
  branch_id: number
  code?: string
  vendor?: string
  items?: string
  items_json?: string
  notes?: string
  date?: string
  status: string
  project_id?: number
  project_name?: string
  created_at: string
}

// ── العملاء/الموردون ──
export interface Client {
  id: number
  tenant_id: string
  name: string
  type: 'عميل' | 'مورد' | 'عميل/مورد'
  created_at: string
}

// ── وثائق QHSE ──
export interface QhseSection {
  docs: QhseDoc[]
  org_chart?: QhseFile
  custom_categories: string[]
}

export interface QhseDoc {
  id: string
  category: string
  name: string
  doc_number?: string
  issue_date?: string
  expiry_date?: string
  notes?: string
  file_url?: string
  file_name?: string
  added_by?: string
  added_at: string
}

export interface QhseFile {
  name: string
  url: string
  uploaded_at: string
}

// ── مشترك ──
export interface Attachment {
  name: string
  url?: string
  data?: string
  size?: number
  type?: string
  uploaded_at?: string
}

export interface TimelineEntry {
  date: string
  title: string
  description?: string
  user?: string
}

// ── API Response ──
export interface ApiResponse<T> {
  data?: T
  error?: string
  count?: number
}

// ── Dashboard Stats ──
export interface DashboardStats {
  activeProjects: number
  delayedProjects: number
  openNcr: number
  lowMaterials: number
  totalVisits: number
  expiredQhse: number
  soonExpiredQhse: number
}
