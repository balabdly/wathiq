import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function loadTypeScript(file, dependencies = {}) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8')
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const exports = {}
  runInNewContext(js, { exports, module: { exports }, URL, require: name => dependencies[name] })
  return exports
}
const { calcGratuity, calcGOSI } = loadTypeScript('../src/app/(dashboard)/hr/hr_utils.ts')
const { calcAnnualLeaveBalance, calcSickLeavePay, calcMonthlySickLeave } = loadTypeScript('../src/lib/hrLeaveCalculations.ts')
const { overtimeHourlyRate, dailyRate, calcAttendanceStats, fetchApprovedSickLeaveByEmployee } =
  loadTypeScript('../src/lib/payrollAttendance.ts')

test('5 exact years: resignation gets ONE THIRD of the full gratuity', () => {
  const result = calcGratuity('2021-11-12', '2026-11-12', 6000, 'استقالة')
  assert.equal(result.years, 5)
  assert.equal(result.fullAmount, 15000)
  assert.equal(result.finalAmount, 5000)
})

test('more than 5 but below 10 years: resignation gets two thirds', () => {
  const result = calcGratuity('2021-05-12', '2026-11-12', 6000, 'استقالة')
  assert.equal(result.years, 5)
  assert.equal(result.months, 6)
  assert.ok(Math.abs(result.fullAmount - 18000) < 100)
  assert.ok(Math.abs(result.finalAmount - 12000) < 100)
})

test('10 full years: resignation earns full gratuity on last actual wage', () => {
  const result = calcGratuity('2016-11-12', '2026-11-12', 6000, 'استقالة')
  assert.equal(result.fullAmount, 45000)
  assert.equal(result.finalAmount, 45000)
})

test('generic dismissal cannot automatically forfeit gratuity', () => {
  const result = calcGratuity('2021-11-12', '2026-11-12', 6000, 'فصل')
  assert.equal(result.finalAmount, 15000)
})

test('article 80 case is explicitly conditional on documented legal grounds', () => {
  const unconfirmed = calcGratuity('2021-11-12', '2026-11-12', 6000, 'فصل تأديبي')
  assert.equal(unconfirmed.finalAmount, 15000)
  assert.match(unconfirmed.entitlement, /المادة 80/)
  const confirmed = calcGratuity('2021-11-12', '2026-11-12', 6000, 'فصل تأديبي', true)
  assert.equal(confirmed.finalAmount, 0)
})

test('proportionate service below one year accrues a nonzero gratuity', () => {
  const result = calcGratuity('2026-01-01', '2026-07-01', 6000, 'انتهاء عقد')
  assert.ok(result.finalAmount > 1400 && result.finalAmount < 1600)
})

test('first five years earn 105 days, NOT 150', () => {
  const r = calcAnnualLeaveBalance('2021-11-12', 0, '2026-11-12')
  assert.equal(r.totalEarned, 105)
  assert.equal(r.annualEntitlement, 30)
})

test('ten years earn 255 leave days before previously taken days', () => {
  const r = calcAnnualLeaveBalance('2016-11-12', 20, '2026-11-12')
  assert.equal(r.totalEarned, 255)
  assert.equal(r.balance, 235)
})

test('leave earned before five-year anniversary remains at 21 per year', () => {
  const r = calcAnnualLeaveBalance('2022-11-12', 0, '2026-11-12')
  assert.equal(r.totalEarned, 84)
  assert.equal(r.annualEntitlement, 21)
})

test('overtime rate uses actual hourly wage plus half basic hourly wage', () => {
  assert.ok(Math.abs(overtimeHourlyRate(4000, 1500, 500, 0) - (6000/240 + 4000/240/2)) < 0.001)
})

test('absence daily rate is based on thirty calendar days, not 26 workdays', () => {
  assert.equal(dailyRate(4000, 1000, 500, 500, 26), 200)
})

test('attendance overtime calculation incorporates fixed allowances', () => {
  const r = calcAttendanceStats([{employee_id:1,status:'حضور',overtime_hours:3}],
    {basic:4000,housing:1500,transport:500,other:0},26)
  assert.equal(r.overtime_hours, 3)
  assert.equal(r.overtime_pay, 100)
})

test('existing Saudi GOSI scheme has correct SAND and occupational breakdown', () => {
  const g = calcGOSI('سعودي', 4000, 1000, 500, 'existing', '2026-11-12')
  assert.equal(g.employeeDeduction, 487.5)
  assert.equal(g.employerContribution, 587.5)
  assert.equal(g.breakdown.employer[1].pct, '0.75%')
  assert.equal(g.breakdown.employer[2].pct, '2%')
})

test('new Saudi GOSI scheme has 10 percent pensions in July 2026', () => {
  const g = calcGOSI('سعودي', 4000, 1000, 500, 'new', '2026-11-12')
  assert.equal(g.employeeDeduction, 537.5)
  assert.equal(g.employerContribution, 637.5)
})

test('non-Saudi occupational contributions are employer-only', () => {
  const g = calcGOSI('مصري', 4000, 1000, 0, 'new', '2026-11-12')
  assert.equal(g.employeeDeduction, 0)
  assert.equal(g.employerContribution, 100)
})

test('GOSI contributory wage is capped', () => {
  const g = calcGOSI('سعودي', 50000, 20000, 0, 'existing', '2026-11-12')
  assert.equal(g.employeeDeduction, 4387.5)
})

test('missing attendance records remain unknown, not fictitiously present', () => {
  const r = calcAttendanceStats([], { basic: 4000, housing: 1500, transport: 500, other: 0 }, 26)
  assert.equal(r.present_days, 0)
  assert.equal(r.absent_days, 0)
  assert.equal(r.has_records, false)
  assert.equal(r.absence_deduct, 0)
})

test('one recorded workday cannot create 25 fictitious absences', () => {
  const r = calcAttendanceStats([
    { employee_id: 1, status: 'حضور', overtime_hours: 2 },
  ], { basic: 4000, housing: 1500, transport: 500, other: 0 }, 26)
  assert.equal(r.present_days, 1)
  assert.equal(r.absent_days, 0)
  assert.equal(r.overtime_hours, 2)
  assert.equal(r.absence_deduct, 0)
})


test('Article 117 sick leave consumes one entitlement across December and January', () => {
  const result = calcSickLeavePay(
    [{ start_date: '2025-12-02', end_date: '2025-12-30' }],
    { start_date: '2025-12-31', end_date: '2026-01-03' },
  )
  assert.equal(result.fullPayDays, 1)
  assert.equal(result.threeQuarterDays, 3)
  assert.equal(result.unpaidDays, 0)
})

test('Article 117 counts overlapping history only once and flags overlapping requests', () => {
  const history = [
    { start_date: '2026-01-01', end_date: '2026-01-20' },
    { start_date: '2026-01-11', end_date: '2026-01-25' },
  ]
  const result = calcSickLeavePay(history, { start_date: '2026-01-26', end_date: '2026-01-31' })
  assert.equal(result.fullPayDays, 5)
  assert.equal(result.threeQuarterDays, 1)
  assert.equal(result.overlaps, false)
  assert.equal(calcSickLeavePay(history, { start_date: '2026-01-24', end_date: '2026-01-26' }).overlaps, true)
})

test('Article 117 separates unpaid entitlement from days requiring review', () => {
  const result = calcSickLeavePay([], { start_date: '2026-01-01', end_date: '2026-05-02' })
  assert.equal(result.fullPayDays, 30)
  assert.equal(result.threeQuarterDays, 60)
  assert.equal(result.unpaidDays, 30)
  assert.equal(result.outsideEntitlementDays, 2)
})

test('Article 117 opens a new sick-leave year after the prior entitlement expires', () => {
  const result = calcSickLeavePay(
    [{ start_date: '2025-03-01', end_date: '2025-04-30' }],
    { start_date: '2026-02-28', end_date: '2026-03-02' },
  )
  assert.equal(result.threeQuarterDays, 1)
  assert.equal(result.fullPayDays, 2)
  assert.equal(calcSickLeavePay([], { start_date: '2026-02-30', end_date: '2026-03-02' }), null)
})

test('payroll deducts only the selected month and excuses matching attendance', () => {
  const sick = calcMonthlySickLeave([
    { start_date: '2025-12-01', end_date: '2026-01-02' },
    { start_date: '2026-01-02', end_date: '2026-01-03' },
  ], '2026-01-01', '2026-01-31')
  assert.equal(sick.fullPayDays, 0)
  assert.equal(sick.threeQuarterDays, 3)
  assert.equal(sick.deductionDays, 0.75)
  const salary = { basic: 6000, housing: 0, transport: 0, other: 0 }
  const attendance = calcAttendanceStats([
    { employee_id: 1, date: '2026-01-02', status: 'غياب' },
    { employee_id: 1, date: '2026-01-05', status: 'غياب' },
  ], salary, 26, sick.coversDate)
  assert.equal(attendance.absence_deduct, 200)
  assert.equal(sick.deductionDays * dailyRate(6000, 0, 0, 0), 150)
})

test('payroll flags days beyond the statutory sick-leave entitlement separately', () => {
  const sick = calcMonthlySickLeave([
    { start_date: '2026-01-01', end_date: '2026-05-03' },
  ], '2026-05-01', '2026-05-31')
  assert.equal(sick.outsideEntitlementDays, 3)
  assert.equal(sick.deductionDays, 0)
})

test('payroll fetches complete approved sick-leave history for the selected company and employees', async () => {
  const queries = []
  const supabase = {
    from(table) {
      const fields = []
      const query = {
        select(value) { fields.push(['select', value]); return this },
        eq(...args) { fields.push(['eq', ...args]); return this },
        in(...args) { fields.push(['in', ...args]); return this },
        lte(...args) { fields.push(['lte', ...args]); return this },
        order(...args) { fields.push(['order', ...args]); return this },
        range(from, to) {
          fields.push(['range', from, to])
          queries.push({ table, fields })
          return {
            async overrideTypes() {
              return { data: Array.from({ length: from === 0 ? 500 : 1 }, () => ({
                employee_id: 42, start_date: '2025-12-01', end_date: '2025-12-01',
              })), error: null }
            },
          }
        },
      }
      return query
    },
  }
  const result = await fetchApprovedSickLeaveByEmployee(supabase, 'tenant-test', [42], '2026-01-31')
  assert.equal(result[42].length, 501)
  assert.deepEqual(queries.map(q => q.fields.at(-1)), [['range', 0, 499], ['range', 500, 999]])
  const fields = JSON.parse(JSON.stringify(queries[0].fields))
  assert.equal(queries[0].table, 'hr_leaves')
  assert.deepEqual(fields.slice(1, 6), [
    ['eq', 'tenant_id', 'tenant-test'],
    ['eq', 'leave_type', 'مرضية'],
    ['eq', 'status', 'موافق'],
    ['in', 'employee_id', [42]],
    ['lte', 'start_date', '2026-01-31'],
  ])
})

const { createOfferEmailLink, createWelcomeEmailLink, getPrintableCompanyLogo, isRecruitmentEmail, hireFieldsFromOffer } =
  loadTypeScript('../src/lib/hrRecruitment.ts')

test('offer email encodes candidate data and rejects recipient and header injection', () => {
  assert.equal(isRecruitmentEmail(' staff+onboard@example.com '), true)
  assert.equal(createOfferEmailLink('staff@example.com\r\nBcc: other@example.com', 'Name', 'Role', 'Company'), null)
  assert.equal(createOfferEmailLink('staff@example.com,other@example.com', 'Name', 'Role', 'Company'), null)
  const link = createOfferEmailLink('staff+onboard@example.com', 'خالد', 'مهندس & مشرف', 'وثيق')
  assert.match(link, /^mailto:staff%2Bonboard@example\.com\?subject=/)
  assert.equal(new URL(link).searchParams.get('subject'), 'عرض وظيفي — مهندس & مشرف')
})

test('offer print accepts web logos and rejects unsafe URL schemes', () => {
  assert.equal(getPrintableCompanyLogo('https://example.com/company.png'), 'https://example.com/company.png')
  assert.equal(getPrintableCompanyLogo('javascript:alert(1)'), null)
  assert.equal(getPrintableCompanyLogo(null), null)
})


test('an accepted offer seeds hiring data without inventing legal name parts or login identity', () => {
  const fields = hireFieldsFromOffer({
    id: 1, tenant_id: 'tenant-test', candidate_name: 'مرشح تجريبي',
    candidate_email: 'candidate@example.test', candidate_phone: '0500000000',
    job_title: 'مهندس', department: 'التنفيذ', start_date: '2027-01-01',
    contract_type: 'مياومة', basic_salary: 6000, housing_allow: 1250,
    transport_allow: 300, other_allow: 0,
  })
  assert.equal(fields.email, 'candidate@example.test')
  assert.equal(fields.mobile, '0500000000')
  assert.equal(fields.hire_date, '2027-01-01')
  assert.equal(fields.contract_type, 'مياومة')
  assert.equal(fields.housing_allow, '1250')
  assert(!('first_name' in fields))
  assert(!('wathiq_login_email' in fields))
})


test('welcome draft requires planned start details and addresses the employee contact email', () => {
  const details = { date: '2027-01-15', time: '08:00', location: 'فرع الرياض', contact: 'فريق الموارد البشرية' }
  assert.equal(createWelcomeEmailLink('person@example.test', 'خالد', 'وثيق', { ...details, time: '' }), null)
  const draft = new URL(createWelcomeEmailLink('person@example.test', 'خالد', 'وثيق', details))
  assert.equal(draft.protocol, 'mailto:')
  assert.equal(draft.pathname, 'person@example.test')
  assert.match(draft.searchParams.get('body'), /2027-01-15.*08:00.*فرع الرياض.*فريق الموارد البشرية/s)
})


const { documentAlertLevel, documentDaysRemaining } = loadTypeScript('../src/lib/hrDocumentExpiry.ts')

test('document expiry distinguishes due today from expired and respects each notice period', () => {
  const today = '2026-12-12'
  assert.equal(documentDaysRemaining('2026-12-11', today), -1)
  assert.equal(documentDaysRemaining(today, today), 0)
  assert.equal(documentDaysRemaining('2027-01-11', today), 30)
  assert.equal(documentDaysRemaining(null, today), null)
  assert.equal(documentAlertLevel(-1, 3), 'expired')
  assert.equal(documentAlertLevel(0, 0), 'urgent')
  assert.equal(documentAlertLevel(4, 3), 'none')
  assert.equal(documentAlertLevel(10, 10), 'critical')
  assert.equal(documentAlertLevel(30, 30), 'warning')
  assert.equal(documentAlertLevel(31, 60), 'early')
  assert.equal(documentAlertLevel(61, 60), 'none')
})


const { calculateSettlementAmounts, getFinalSalaryDays } = loadTypeScript('../src/lib/hrFinalSettlement.ts', {
  './hrLeaveCalculations': { calcAnnualLeaveBalance },
})

test('a full final month is capped at 30 pay days, including February', () => {
  assert.equal(getFinalSalaryDays('2024-01-31', '2026-01-31'), 30)
  assert.equal(getFinalSalaryDays('2024-01-31', '2026-02-28'), 30)
  assert.equal(getFinalSalaryDays('2026-01-20', '2026-01-31'), 12)
  assert.equal(getFinalSalaryDays('2026-02-01', '2026-01-31'), null)
})

test('settlement excludes paid salary and future leave; an unpaid run blocks settlement', () => {
  const data = {
    hireDate: '2024-01-31', lastWorkingDay: '2026-01-31', monthlyWage: 6000, gratuity: 6000,
    payrollStatuses: ['مدفوع'],
    annualLeaves: [
      { employee_id: 42, start_date: '2025-03-05', end_date: '2025-03-14', days: 10 },
      { employee_id: 42, start_date: '2026-02-09', end_date: '2026-02-13', days: 5 },
    ],
  }
  const result = calculateSettlementAmounts(data)
  assert.equal(result.salary, 0)
  assert.equal(result.leaveBalance, 32)
  assert.equal(result.leaveCompensation, 6400)
  assert.equal(result.total, 12400)
  assert.equal(calculateSettlementAmounts({ ...data, payrollStatuses: [] }).total, 18400)
  assert.match(calculateSettlementAmounts({ ...data, payrollStatuses: ['مرحّل للمالية'] }).error, /مسير غير مدفوع/)
})

test('settlement counts only days of annual leave through the last working day', () => {
  const result = calculateSettlementAmounts({
    hireDate: '2024-01-31', lastWorkingDay: '2026-01-31', monthlyWage: 6000, gratuity: 6000,
    payrollStatuses: [],
    annualLeaves: [{ employee_id: 42, start_date: '2026-01-29', end_date: '2026-02-02', days: 5 }],
  })
  assert.equal(result.leaveBalance, 39)
  assert.equal(result.leaveCompensation, 7800)
})
