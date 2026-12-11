export type InspectionFinding = {
  no: number
  item: string
  result: 'مطابق' | 'غير مطابق' | 'لا ينطبق'
}

export type EnvEmployee = { id: number; name: string; job_title: string | null }

export type EnvIncident = {
  id: number
  date: string | null
  description: string | null
  environmental_impact: string | null
  immediate_action: string | null
  location: string | null
  notes: string | null
  penalty_amount: number | null
  reported_by: string | null
  root_cause: string | null
  severity: string | null
  status: string | null
  time: string | null
  type: string | null
}

export type EnvWaste = {
  id: number
  classification: string | null
  cost: number | null
  date: string | null
  disposal_method: string | null
  license_expiry: string | null
  license_no: string | null
  notes: string | null
  quantity_ton: number | null
  receiver: string | null
  waste_type: string | null
}

export type EnvChemical = {
  id: number
  chemical_formula: string | null
  emergency_contact: string | null
  expiry_date: string | null
  ghs_class: string | null
  ghs_hazard: string | null
  msds_date: string | null
  msds_status: string | null
  name: string | null
  notes: string | null
  quantity: number | null
  status: string | null
  storage_location: string | null
  storage_temp: string | null
  supplier: string | null
  unit: string | null
}

export type EnvEmission = {
  id: number
  month: string | null
  notes: string | null
  quantity: number | null
  scope: string | null
  source: string | null
  target: number | null
  unit: string | null
  year: number | null
}

export type EnvWater = {
  id: number
  consumption_m3: number | null
  cost: number | null
  month: string | null
  notes: string | null
  recycled_m3: number | null
  source: string | null
  target_m3: number | null
  treated_m3: number | null
  year: number | null
}

export type EnvCert = {
  id: number
  cert_no: string | null
  cert_type: string | null
  expiry_date: string | null
  issue_date: string | null
  issuer: string | null
  notes: string | null
  notify_days: number | null
  standard_ref: string | null
  status: string | null
  title: string | null
}

export type EnvTraining = {
  id: number
  cert_number: string | null
  course_name: string | null
  employee_id: number | null
  employee_name: string | null
  expiry_date: string | null
  iso_ref: string | null
  notes: string | null
  provider: string | null
  result: string | null
  training_date: string | null
}

export type EnvInspection = {
  id: number
  checklist_items: number | null
  date: string | null
  findings: InspectionFinding[] | string | null
  inspector_name: string | null
  location: string | null
  notes: string | null
  overall_result: string | null
  status: string | null
  violations: number | null
}

export type EnvironmentRecords = {
  incidents: EnvIncident
  waste: EnvWaste
  chemicals: EnvChemical
  emissions: EnvEmission
  water: EnvWater
  certs: EnvCert
  training: EnvTraining
  inspections: EnvInspection
}

export type EnvSection = keyof EnvironmentRecords
export type EnvSelection = {
  [K in EnvSection]: [type: K, item: EnvironmentRecords[K]]
}[EnvSection]
