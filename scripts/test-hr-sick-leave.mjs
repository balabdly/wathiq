import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const tsSource = readFileSync('src/lib/hrSickLeave.ts','utf8')
const compiled = ts.transpileModule(tsSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
const exports = {}
runInNewContext(compiled,{exports,module:{exports}})
const {calculateSickLeavePayByCycle:calc} = exports

test('Article 117: a first sick leave crossing December 31st has one continuous cycle', () => {
  const first = [{start_date:'2026-12-20',end_date:'2027-01-10'}] // 22 days
  const result = calc(first,'2027-01-11','2027-02-01') // 22 days, 8 full + 14 partial
  assert.equal(result.fullDays,8)
  assert.equal(result.threeQuarterDays,14)
  assert.equal(result.unpaidDays,0)
})
test('Article 117: 30 full, 60 three-quarter, 30 unpaid, not Jan-December', () => {
  const result=calc([],'2026-11-01','2027-02-28')
  assert.equal(result.totalRequestedDays,120)
  assert.equal(result.fullDays,30)
  assert.equal(result.threeQuarterDays,60)
  assert.equal(result.unpaidDays,30)
})
test('Article 117: reset occurs on first new leave AFTER a full cycle', () => {
  const prior=[{start_date:'2026-03-15',end_date:'2026-04-13'}]
  const r=calc(prior,'2027-03-15','2027-03-17')
  assert.equal(r.fullDays,3)
})
test('Article 117: a new January year does not restart 30 full-pay days', () => {
  const prior=[{start_date:'2026-12-01',end_date:'2026-12-30'}]
  const r=calc(prior,'2027-01-01','2027-01-05')
  assert.equal(r.fullDays,0)
  assert.equal(r.threeQuarterDays,5)
})
test('Approved-day overlap is reported instead of double-accruing', () => {
  const r=calc([{start_date:'2026-08-01',end_date:'2026-08-04'}],'2026-08-04','2026-08-06')
  assert.equal(r.overlappingDays,1)
  assert.equal(r.totalRequestedDays,3)
})
test('Distinct prior periods are accumulated in a common first-sick-day cycle', () => {
  const prior=[{start_date:'2026-06-01',end_date:'2026-06-20'}, {start_date:'2026-10-01',end_date:'2026-10-10'}]
  const r=calc(prior,'2026-12-05','2026-12-09')
  assert.equal(r.threeQuarterDays,5)
  assert.equal(r.fullDays,0)
})
test('Invalid date or range is rejected', () => {
  assert.throws(()=>calc([],'2026-02-30','2026-03-01'))
  assert.throws(()=>calc([],'2026-09-07','2026-09-06'))
})
