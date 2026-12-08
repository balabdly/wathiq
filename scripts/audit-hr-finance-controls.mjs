/**
 * Read-only source audit for the mandatory HR + financial approval rollout.
 * This scanner deliberately does not grant any permissions or modify records.
 * Default mode generates diagnostic findings. --strict fails when any P0/P1
 * route still performs a sensitive approval without a trusted server guard.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const checks = [
  {
    id: 'FIN-01', severity: 'P0',
    file: 'src/app/(dashboard)/hr/payroll/page.tsx',
    description: 'HR currently approves payroll in the browser before finance authorization',
    needle: "const isHRHead = isAdmin || currentUser?.role === 'مدير الموارد البشرية'",
    relatedNeedle: ".update({ status: 'معتمد' })",
  },
  {
    id: 'FIN-02', severity: 'P0',
    file: 'src/app/(dashboard)/finance/treasury/transfers/page.tsx',
    description: 'Internal transfers create approved treasury transactions immediately',
    needle: "status: 'معتمد'",
    relatedNeedle: 'journalInternalTransfer',
  },
  {
    id: 'FIN-03', severity: 'P0',
    file: 'src/lib/journal.ts',
    description: 'Shared journal creation posts approved headers directly',
    needle: "status:         'معتمد'",
    relatedNeedle: ".from('finance_journal_entries')",
  },
  {
    id: 'FIN-04', severity: 'P1',
    file: 'src/app/(dashboard)/finance/purchases/orders/page.tsx',
    description: 'PO approval status is set by the browser',
    needle: "async function approvePO(",
    relatedNeedle: ".update({ status: 'مرسل' })",
  },
  {
    id: 'FIN-05', severity: 'P1',
    file: 'src/app/(dashboard)/hr/payroll/page.tsx',
    description: 'Final settlement approval is issued from client-side code',
    needle: "async function handleApproveSettlement(",
    relatedNeedle: ".from('hr_settlements').update({ status: 'معتمد' })",
  },
  {
    id: 'HR-01', severity: 'P1',
    file: 'src/app/(dashboard)/hr/leaves/page.tsx',
    description: 'Leave state transitions and approval are written from the browser',
    needle: 'async function handleApproveDirect(',
    relatedNeedle: ".from('hr_leaves').update(patch)",
  },
  {
    id: 'HR-02', severity: 'P1',
    file: 'src/app/(dashboard)/hr/components/Terminations.tsx',
    description: 'Saving a termination record can deactivate a login without final approval',
    needle: ".update({ is_active: false })",
    relatedNeedle: "status: 'نهائي'",
  },
  {
    id: 'HR-03', severity: 'P1',
    file: 'src/app/(dashboard)/hr/leaves/page.tsx',
    description: 'Sick leave year is grouped by calendar year, not from first sick leave',
    needle: "new Date(l.start_date).getFullYear() === currentYear",
    relatedNeedle: 'sickDaysMap',
  },
]
const findings = []
for (const check of checks) {
  const content = readFileSync(resolve(check.file), 'utf8')
  const text = content.split('\n')
  const line = text.findIndex(row => row.includes(check.needle))
  const related = text.findIndex(row => row.includes(check.relatedNeedle))
  if (line < 0 || related < 0) continue
  findings.push({
    id: check.id, severity: check.severity, file: check.file,
    line: line + 1, description: check.description,
  })
}
console.log('HR + FINANCE AUTHORIZATION — read-only diagnostic audit')
console.log('Source branch: current checkout; DB role/RLS findings are documented separately.')
for (const f of findings) {
  console.log(`[${f.severity}] ${f.id} ${f.file}:${f.line} — ${f.description}`)
}
console.log(`Open known static findings: ${findings.length}/${checks.length}`)
console.log('See docs/audits/2026-12-08-hr-finance-approval-review.md for live DB evidence and acceptance tests.')
if (process.argv.includes('--strict') && findings.length) {
  console.error('Approval enforcement release gate FAILED: unresolved privileged workflows remain.')
  process.exitCode = 1
}
