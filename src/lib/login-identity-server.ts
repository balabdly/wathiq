import type { SupabaseClient } from '@supabase/supabase-js'

export function normalizeLoginIdentifier(value: string) {
  const trimmed = value.trim().toLowerCase()
  if (!/^[0-9٠-٩۰-۹]+$/.test(trimmed)) return trimmed
  return trimmed.replace(/[٠-٩۰-۹]/g, digit =>
    String(digit.charCodeAt(0) - (digit.charCodeAt(0) >= 0x6f0 ? 0x6f0 : 0x660)))
}

export function exactLoginPattern(value: string) {
  return value.replace(/[%_\\*]/g, '\\$&')
}

export async function findHrLoginRecords(admin: SupabaseClient, identifier: string, byEmail: boolean) {
  const { data, error } = await admin.from('hr_employees')
    .select('id, tenant_id, employee_id, wathiq_login_email')
    .eq('is_active', true)
    .ilike(byEmail ? 'wathiq_login_email' : 'employee_number', exactLoginPattern(identifier))
    .limit(21)
  if (error) throw error
  return data || []
}
