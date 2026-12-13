'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'
import { ArrowLeft, BriefcaseBusiness } from 'lucide-react'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import { formatDate } from '@/lib/utils'
import type { AcceptedHireOffer } from '@/lib/hrRecruitment'
import type { HREmployee } from '../hr_types'
import JobOffers, { type OfferCandidateDraft } from '../components/JobOffers'
import HireEmployee from '../components/HireEmployee'
import RecruitmentJobs from './RecruitmentJobs'

const tabs = [
  { id: 'jobs', label: 'الوظائف' },
  { id: 'applicants', label: 'المتقدمون' },
  { id: 'pipeline', label: 'مراحل الترشيح' },
  { id: 'offers', label: 'العروض الوظيفية' },
  { id: 'hire', label: 'التعيين' },
  { id: 'onboarding', label: 'المباشرة' },
] as const

type RecruitmentTab = typeof tabs[number]['id']

function tabHref(tab: RecruitmentTab) {
  return tab === 'jobs' ? '/hr/recruitment' : `/hr/recruitment?tab=${tab}`
}

export default function RecruitmentPage() {
  return <Suspense fallback={<p role="status">جاري تحميل التوظيف والانضمام…</p>}><Recruitment /></Suspense>
}

function Recruitment() {
  const { tenant, currentUser } = useStore()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [hireOffer, setHireOffer] = useState<AcceptedHireOffer | null>(null)
  const [candidateDraft, setCandidateDraft] = useState<OfferCandidateDraft | null>(null)
  const canManageOffers = currentUser?.role === 'مدير عام' || currentUser?.role === 'مدير الموارد البشرية'
    || !!currentUser?.permissions?.includes('hr')
  const availableTabs = tabs.filter(tab => tab.id !== 'offers' || canManageOffers)
  const view = availableTabs.find(tab => tab.id === searchParams.get('tab'))?.id ?? 'jobs'
  const candidate = candidateDraft?.tenantId === tenant?.id ? candidateDraft : null
  const offer = hireOffer?.tenant_id === tenant?.id ? hireOffer : null

  return (
    <div className="space-y-4">
      <h1 className="flex items-center gap-2 text-xl font-bold">
        <BriefcaseBusiness size={20} aria-hidden /> التوظيف والانضمام
      </h1>
      <nav aria-label="مسار التوظيف" className="flex flex-wrap gap-2 rounded-xl bg-[var(--bg2)] p-2">
        {availableTabs.map(tab => (
          <Link key={tab.id} href={tabHref(tab.id)} prefetch={false}
            aria-current={view === tab.id ? 'page' : undefined}
            onClick={() => { if (tab.id !== 'hire') setHireOffer(null); setCandidateDraft(null) }}
            className={`btn btn-sm ${view === tab.id ? 'btn-primary' : 'btn-ghost'}`}>
            {tab.label}
          </Link>
        ))}
      </nav>

      {tenant && (
        <>
          {(view === 'jobs' || view === 'applicants' || view === 'pipeline') && (
            <RecruitmentJobs key={tenant.id} view={view} onView={tab => router.push(tabHref(tab))}
              onPrepareOffer={canManageOffers ? draft => { setCandidateDraft(draft); router.push(tabHref('offers')) } : undefined} />
          )}
          {view === 'offers' && canManageOffers && (
            <OffersWithEmployees key={tenant.id} tenant={tenant} candidate={candidate} onHire={accepted => {
              setCandidateDraft(null)
              setHireOffer(accepted)
              router.push(tabHref('hire'))
            }} />
          )}
          {view === 'hire' && (
            <HireEmployee key={`${tenant.id}:${offer?.id ?? ''}`} offer={offer}
              onSuccess={() => { setHireOffer(null); router.push(tabHref('onboarding')) }}
              onCancel={() => { setHireOffer(null); router.push(tabHref(offer && canManageOffers ? 'offers' : 'jobs')) }} />
          )}
          {view === 'onboarding' && <PendingStarts key={tenant.id} tenantId={tenant.id} />}
        </>
      )}
    </div>
  )
}

function OffersWithEmployees({ tenant, onHire, candidate }: {
  tenant: NonNullable<ReturnType<typeof useStore.getState>['tenant']>
  onHire: (offer: AcceptedHireOffer) => void
  candidate: OfferCandidateDraft | null
}) {
  const [employees, setEmployees] = useState<HREmployee[]>([])
  const tenantId = tenant.id

  useEffect(() => {
    const controller = new AbortController()
    void supabase.from('hr_employees')
      .select('id, tenant_id, name, job_title, department, email, mobile, phone, contract_type, basic_salary, housing_allow, transport_allow, other_allow, hire_date, is_active')
      .eq('tenant_id', tenantId).eq('is_active', true).order('employee_number')
      .abortSignal(controller.signal).overrideTypes<HREmployee[], { merge: false }>()
      .then(({ data }) => { if (!controller.signal.aborted) setEmployees(data ?? []) })
    return () => controller.abort()
  }, [tenantId])

  return <JobOffers tenant={tenant} hrEmployees={employees} onHire={onHire} candidate={candidate} />
}

type PendingStart = {
  id: number; name: string | null; employee_number: string | null
  job_title: string | null; expected_start_date: string
}

function PendingStarts({ tenantId }: { tenantId: string }) {
  const [result, setResult] = useState<{ rows: PendingStart[]; failed: boolean } | null>(null)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void supabase.from('hr_employees').select('id, name, employee_number, job_title, expected_start_date')
      .eq('tenant_id', tenantId).eq('is_active', false)
      .not('expected_start_date', 'is', null).is('onboarding_confirmed_at', null)
      .order('expected_start_date').order('id')
      .abortSignal(controller.signal).overrideTypes<PendingStart[], { merge: false }>()
      .then(({ data, error }) => {
        if (!controller.signal.aborted) setResult({ rows: data ?? [], failed: Boolean(error) })
      })
    return () => controller.abort()
  }, [tenantId, refresh])

  return (
    <section className="card space-y-3 p-4">
      <h2 className="font-semibold">بانتظار المباشرة</h2>
      {result === null ? <p role="status">جاري تحميل الموظفين…</p>
        : result.failed ? (
          <div role="alert">
            <p>تعذّر تحميل قائمة المباشرة.</p>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
              setResult(null); setRefresh(value => value + 1)
            }}>إعادة المحاولة</button>
          </div>
        ) : result.rows.length === 0 ? <p>لا يوجد موظفون بانتظار المباشرة.</p>
          : <ul className="divide-y divide-[var(--border)]">{result.rows.map(employee => (
            <li key={employee.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div>
                <p className="font-medium">{employee.name ?? 'موظف'}{employee.employee_number && ` · ${employee.employee_number}`}</p>
                <p className="text-sm text-[var(--text3)]">{employee.job_title && `${employee.job_title} · `}المباشرة المتوقعة {formatDate(employee.expected_start_date)}</p>
              </div>
              <Link href={`/hr/employees/${employee.id}#onboarding`} className="btn btn-ghost btn-sm">
                فتح ملف المباشرة <ArrowLeft size={14} aria-hidden />
              </Link>
            </li>
          ))}</ul>}
    </section>
  )
}
