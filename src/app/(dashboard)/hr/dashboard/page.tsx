'use client'
import SummaryCards from '@/components/ui/SummaryCards'
import { useEffect, useState } from 'react'
import { WATHIQ_APPS, canSeeAppTab } from '@/lib/app-navigation'
import { useStore } from '@/hooks/useStore'
import { supabase } from '@/lib/supabase'
import { Users, Banknote, AlertTriangle, Clock, ShieldAlert } from 'lucide-react'
import Link from 'next/link'

type EmployeeName = { name: string } | null
type PendingLeave = {
  id: number; employee: EmployeeName; leave_type: string; start_date: string; days: number
}
type ExpiringIqama = { id: number; iqama_expiry: string; name: string }
type EndedLeave = {
  id: number; employee_id: number; employee: EmployeeName; end_date: string; leave_type: string; days: number
}
type OverdueReturn = EndedLeave & { overdue_days: number }


export default function HRDashboard() {
  const tenantId = useStore(state => state.tenant?.id)
  return <TenantHRDashboard key={tenantId} tenantId={tenantId} />
}

function TenantHRDashboard({ tenantId }: { tenantId?: string }) {
  const currentUser = useStore(state => state.currentUser)
  const shortcuts = WATHIQ_APPS.find(app => app.id === 'hr')?.tabs
    .filter(tab => tab.href !== '/hr/dashboard' && canSeeAppTab(tab, currentUser)) ?? []
  const [asOf] = useState(() => Date.now())
  const [stats, setStats] = useState({
    totalActive: 0, saudiCount: 0, expatCount: 0,
    pendingLeaves: 0,
    expiringIqama: 0,
    unpaidPayrolls: 0, notReturnedCount: 0,
  })
  const [pendingLeavesList, setPendingLeavesList] = useState<PendingLeave[]>([])
  const [expiringList, setExpiringList] = useState<ExpiringIqama[]>([])
  const [absentList, setAbsentList] = useState<OverdueReturn[]>([])

  useEffect(() => {
    if (!tenantId) return
    let current = true
    async function load() {
      const now = new Date()
      const thisMonth = now.getMonth() + 1
      const thisYear = now.getFullYear()
      const in60Days = new Date(now.getTime() + 60 * 86400000).toISOString().split('T')[0]


      const [empRes, leavesRes, iqamaRes, payrollRes, absentRes] = await Promise.all([
        supabase.from('hr_employees')
          .select('id, nationality')
          .eq('tenant_id', tenantId).eq('is_active', true),
        supabase.from('hr_leaves')
          .select('id, status, employee:hr_employees!hr_leaves_employee_id_fkey(name), leave_type, start_date, days')
          .eq('tenant_id', tenantId).in('status', ['بانتظار الموافقة', 'قيد موافقة المدير المباشر', 'قيد موافقة مدير الإدارة']).overrideTypes<PendingLeave[], { merge: false }>(),
        supabase.from('hr_employees')
          .select('id, iqama_expiry, name')
          .eq('tenant_id', tenantId).eq('is_active', true)
          .not('iqama_expiry', 'is', null)
          .lte('iqama_expiry', in60Days).overrideTypes<ExpiringIqama[], { merge: false }>(),
        supabase.from('hr_payroll')
          .select('id').eq('tenant_id', tenantId)
          .eq('month', thisMonth).eq('year', thisYear).eq('status', 'مسودة'),
        // الموظفون الذين انتهت إجازتهم ولم يسجلوا حضوراً
        supabase.from('hr_leaves')
          .select('id, employee_id, end_date, leave_type, days, employee:hr_employees!hr_leaves_employee_id_fkey(name)')
          .eq('tenant_id', tenantId)
          .eq('status', 'موافق')
          .lt('end_date', now.toISOString().split('T')[0])
          .gte('end_date', new Date(now.getTime() - 30 * 86400000).toISOString().split('T')[0]).overrideTypes<EndedLeave[], { merge: false }>(),
      ])

      const emps = empRes.data || []
      const saudi = emps.filter(e => e.nationality === 'سعودي').length

      // تصفية الموظفين الذين انتهت إجازتهم ولم يسجلوا حضوراً بعد
      const recentLeaves = absentRes.data || []
      // جلب سجلات الحضور لهؤلاء الموظفين بعد تاريخ انتهاء إجازتهم
      const absentEmployees: OverdueReturn[] = []
      for (const leave of recentLeaves) {
        if (!current) return
        const { data: attendance } = await supabase
          .from('hr_attendance')
          .select('id')
          .eq('tenant_id', tenantId)
          .eq('employee_id', leave.employee_id)
          .eq('status', 'حضور')
          .gt('date', leave.end_date)
          .limit(1)
        if (!attendance || attendance.length === 0) {
          const overdueDays = Math.ceil((now.getTime() - new Date(leave.end_date).getTime()) / 86400000)
          absentEmployees.push({ ...leave, overdue_days: overdueDays })
        }
      }

      if (!current) return
      setStats({
        totalActive: emps.length, saudiCount: saudi, expatCount: emps.length - saudi,
        pendingLeaves: leavesRes.data?.length || 0,
        expiringIqama: iqamaRes.data?.length || 0,
        unpaidPayrolls: payrollRes.data?.length || 0,
        notReturnedCount: absentEmployees.length,
      })
      setPendingLeavesList(leavesRes.data || [])
      setExpiringList(iqamaRes.data || [])
      setAbsentList(absentEmployees)
    }
    void load()
    return () => { current = false }
  }, [tenantId])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }} className="fade-in">
      <div>
        <h1 className="text-xl font-bold text-gray-800" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Users style={{ width: '22px', height: '22px', color: 'var(--primary)' }} /> لوحة تحكم الموارد البشرية
        </h1>
        <p className="text-gray-400 text-sm" style={{ marginTop: '2px' }}>نظرة عامة على الموظفين والإجازات والرواتب</p>
      </div>

      <SummaryCards metrics={[
        { label: 'الموظفون النشطون', value: stats.totalActive, detail: `${stats.saudiCount} سعودي · ${stats.expatCount} وافد`, icon: <Users />, href: '/hr' },
        { label: 'طلبات الإجازة المعلقة', value: stats.pendingLeaves, tone: stats.pendingLeaves > 0 ? 'warning' : undefined, icon: <Clock />, href: '/hr/leaves' },
        { label: 'إقامات تنتهي خلال 60 يومًا', value: stats.expiringIqama, tone: stats.expiringIqama > 0 ? 'danger' : undefined, icon: <AlertTriangle />, href: '/hr' },
        { label: 'موظفون تأخروا في العودة', value: stats.notReturnedCount, tone: stats.notReturnedCount > 0 ? 'danger' : undefined, icon: <ShieldAlert />, href: '/hr/leaves' },
        { label: 'مسيرات هذا الشهر قيد المراجعة', value: stats.unpaidPayrolls, tone: stats.unpaidPayrolls > 0 ? 'warning' : undefined, icon: <Banknote />, href: '/hr/payroll' },
      ]} />

      {/* تنبيه: لم يعودوا من إجازتهم */}
      {absentList.length > 0 && (
        <div className="card" style={{ padding: '0', overflow: 'hidden', border: '1px solid #fca5a5' }}>
          <div style={{ padding: '14px 16px', borderBottom: '1px solid #fca5a5', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#fef2f2' }}>
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', color: '#c81e1e' }}>
              <ShieldAlert style={{ width: '16px', height: '16px' }} />
              موظفون لم يعودوا من إجازتهم
            </div>
            <Link href="/hr/leaves" style={{ fontSize: '0.78rem', color: '#c81e1e', textDecoration: 'none' }}>عرض الكل ←</Link>
          </div>
          {absentList.slice(0, 5).map(l => {
            const isSerious = l.overdue_days >= 5
            return (
              <div key={l.id} style={{ padding: '12px 16px', borderBottom: '1px solid var(--bg2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{l.employee?.name}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text3)' }}>
                    {l.leave_type} · كان يجب العودة: {l.end_date}
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                  <span style={{
                    background: isSerious ? '#fef2f2' : '#fffbeb',
                    color: isSerious ? '#c81e1e' : '#92400e',
                    borderRadius: '20px', padding: '3px 10px',
                    fontSize: '0.72rem', fontWeight: 700,
                  }}>
                    {l.overdue_days} يوم تأخير
                  </span>
                  {isSerious && (
                    <Link href="/hr/disciplinary" style={{ fontSize: '0.68rem', color: '#c81e1e', textDecoration: 'none', fontWeight: 600 }}>
                      ← إصدار إنذار
                    </Link>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* طلبات الإجازة المعلقة */}
        <div className="card" style={{ padding: '0', overflow: 'hidden' }}>
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Clock style={{ width: '16px', height: '16px', color: '#e6820a' }} />
              طلبات إجازة بانتظار الموافقة
            </div>
            <Link href="/hr/leaves" style={{ fontSize: '0.78rem', color: 'var(--primary)', textDecoration: 'none' }}>عرض الكل ←</Link>
          </div>
          {pendingLeavesList.length === 0 ? (
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text3)', fontSize: '0.875rem' }}>
              ✅ لا توجد طلبات معلقة
            </div>
          ) : (
            pendingLeavesList.slice(0, 5).map(l => (
              <div key={l.id} style={{ padding: '12px 16px', borderBottom: '1px solid var(--bg2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{l.employee?.name}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text3)' }}>{l.leave_type} · {l.days} يوم · {l.start_date}</div>
                </div>
                <span style={{ background: '#fffbeb', color: '#92400e', borderRadius: '20px', padding: '3px 10px', fontSize: '0.72rem', fontWeight: 600 }}>⏳ معلق</span>
              </div>
            ))
          )}
        </div>

        {/* إقامات تنتهي قريباً */}
        <div className="card" style={{ padding: '0', overflow: 'hidden' }}>
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle style={{ width: '16px', height: '16px', color: '#c81e1e' }} />
              إقامات تنتهي خلال 60 يوم
            </div>
            <Link href="/hr" style={{ fontSize: '0.78rem', color: 'var(--primary)', textDecoration: 'none' }}>عرض الكل ←</Link>
          </div>
          {expiringList.length === 0 ? (
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text3)', fontSize: '0.875rem' }}>
              ✅ لا توجد إقامات منتهية قريباً
            </div>
          ) : (
            expiringList.slice(0, 5).map(e => {
              const days = e.iqama_expiry
                ? Math.ceil((new Date(e.iqama_expiry).getTime() - asOf) / 86400000)
                : null
              return (
                <div key={e.id} style={{ padding: '12px 16px', borderBottom: '1px solid var(--bg2)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{e.name}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text3)' }}>تنتهي: {e.iqama_expiry}</div>
                  </div>
                  <span style={{ background: days! <= 0 ? '#fef2f2' : '#fffbeb', color: days! <= 0 ? '#c81e1e' : '#92400e', borderRadius: '20px', padding: '3px 10px', fontSize: '0.72rem', fontWeight: 600 }}>
                    {days! <= 0 ? `منتهية ${Math.abs(days!)} يوم` : `${days} يوم`}
                  </span>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* روابط سريعة */}
      <div className="card" style={{ padding: '16px' }}>
        <div style={{ fontWeight: 700, marginBottom: '14px', fontSize: '0.875rem' }}>🔗 وصول سريع</div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {shortcuts.map(l => (
            <Link key={l.href} href={l.href}
              style={{ padding: '8px 14px', background: 'var(--bg2)', borderRadius: '8px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text)', textDecoration: 'none', border: '1px solid var(--border)' }}
              onMouseEnter={e => (e.currentTarget.style.background = 'var(--primary-light)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'var(--bg2)')}>
              {l.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  )
}
