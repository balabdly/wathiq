'use client'

import { useState } from 'react'
import { supabase } from '@/lib/supabase'
import { previewProjectShares } from '@/lib/purchase-project-allocation'
import type { POItem, Project, PurchaseProjectShare } from '@/lib/purchases-types'

export default function PurchaseProjectAllocation({ line, projects, tenantId, onChange }: {
  line: POItem
  projects: Project[]
  tenantId: string
  onChange: (shares: PurchaseProjectShare[]) => void
}) {
  const shares = line.project_allocations ?? []
  const [catalog, setCatalog] = useState('')
  const [unit, setUnit] = useState('م طولي')
  const [calculating, setCalculating] = useState(false)
  const [message, setMessage] = useState('')
  const [dimensions, setDimensions] = useState<Record<number, { length?: string; width?: string; depth?: string }>>({})
  const preview = previewProjectShares(line)

  function setWeight(projectId: number, weight: number) {
    onChange(shares.map(share => share.project_id === projectId ? { project_id: projectId, weight } : share))
  }

  async function loadBoqWeights() {
    if (!catalog.trim() || shares.length < 2) return
    setCalculating(true)
    setMessage('')
    try {
      const { data: versions, error } = await supabase.from('project_boq_versions')
        .select('id, project_id, version_no').eq('tenant_id', tenantId).eq('status', 'ACTIVE')
        .in('project_id', shares.map(share => share.project_id)).order('version_no', { ascending: false })
      if (error) throw error
      const versionByProject = new Map<number, number>()
      for (const version of versions ?? []) {
        if (!versionByProject.has(version.project_id)) versionByProject.set(version.project_id, version.id)
      }
      const versionIds = [...versionByProject.values()]
      if (!versionIds.length) {
        setMessage('لا توجد مقايسات معتمدة للمشاريع المختارة. أدخل الأمتار التي تغطيها الشحنة.')
        return
      }
      const { data: lines, error: linesError } = await supabase.from('project_boq_lines')
        .select('boq_version_id, qty_planned').eq('tenant_id', tenantId).eq('catalog_no', catalog.trim())
        .eq('unit', unit.trim()).in('boq_version_id', versionIds)
      if (linesError) throw linesError
      const quantities = new Map<number, number>()
      for (const boqLine of lines ?? []) {
        quantities.set(boqLine.boq_version_id, (quantities.get(boqLine.boq_version_id) ?? 0) + Number(boqLine.qty_planned))
      }
      const next = shares.map(share => ({
        project_id: share.project_id,
        weight: quantities.get(versionByProject.get(share.project_id) ?? -1) ?? 0,
      }))
      onChange(next)
      setMessage(next.some(share => share.weight <= 0)
        ? 'بعض المشاريع لا تحتوي على البند بهذه الوحدة. أدخل الكمية لها بنفس وحدة القياس.'
        : 'تم جلب كميات المقايسات المعتمدة. عدّلها إذا كانت الشحنة تغطي جزءًا منها.')
    } catch {
      setMessage('تعذّر جلب كميات المقايسة.')
    } finally {
      setCalculating(false)
    }
  }

  return (
    <details className="rounded border border-[var(--border)] p-3">
      <summary className="cursor-pointer font-semibold">
        {line.description || 'بند جديد'} · {shares.length ? `التوزيع على ${shares.length} مشروع` : 'اختيار المشاريع'}
      </summary>
      <fieldset className="mt-3" disabled={calculating}>
        <legend>المشاريع</legend>
        <div className="max-h-36 space-y-1 overflow-y-auto">
          {projects.map(project => (
            <label className="flex items-center gap-2" key={project.id}>
              <input type="checkbox" checked={shares.some(share => share.project_id === project.id)}
                onChange={event => onChange(event.target.checked
                  ? [...shares, { project_id: project.id, weight: 0 }]
                  : shares.filter(share => share.project_id !== project.id))} />
              {project.name}
            </label>
          ))}
        </div>
      </fieldset>
      {shares.length > 1 && (
        <fieldset disabled={calculating} className="my-3 space-y-3">
          <legend className="font-medium">أساس التوزيع للمشاريع المختارة</legend>
          <div className="flex flex-wrap items-end gap-2">
            <label>رقم بند المقايسة<input className="input" value={catalog} onChange={event => setCatalog(event.target.value)} /></label>
            <label>وحدة القياس في المقايسة<input className="input" value={unit} onChange={event => setUnit(event.target.value)} /></label>
            <button className="btn btn-ghost" type="button" disabled={!catalog.trim() || !unit.trim()}
              onClick={() => void loadBoqWeights()}>{calculating ? 'جاري التحميل…' : 'جلب الكميات من المقايسة'}</button>
          </div>
          {message && <p role="status">{message}</p>}
          <p className="text-sm">استخدم وحدة قياس واحدة للجميع. عند تماثل الأبعاد أدخل الأمتار الطولية، وعند اختلافها احسب الحجم لكل مشروع.</p>
          {shares.map(share => (
            <div key={share.project_id} className="space-y-2 rounded border border-[var(--border)] p-2">
              <label>{projects.find(project => project.id === share.project_id)?.name ?? share.project_id}
                <input className="input" type="number" step="any" min="0" value={share.weight || ''}
                  onChange={event => setWeight(share.project_id, Number(event.target.value))} />
              </label>
              <details>
                <summary className="cursor-pointer text-sm">حساب الحجم من أبعاد الصب</summary>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(['length', 'width', 'depth'] as const).map((field, index) => (
                    <label key={field}>{['الطول بالمتر', 'العرض بالمتر', 'السماكة بالمتر'][index]}
                      <input className="input" type="number" step="any" min="0" value={dimensions[share.project_id]?.[field] ?? ''}
                        onChange={event => {
                          const next = { ...dimensions[share.project_id], [field]: event.target.value }
                          setDimensions(previous => ({ ...previous, [share.project_id]: next }))
                          setWeight(share.project_id, Number(next.length ?? 0) * Number(next.width ?? 0) * Number(next.depth ?? 0))
                        }} />
                    </label>
                  ))}
                </div>
              </details>
            </div>
          ))}
        </fieldset>
      )}
      {preview.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {preview.map(share => <li key={share.project_id}>
            {projects.find(project => project.id === share.project_id)?.name ?? share.project_id} · {share.quantity.toLocaleString('ar-SA')} {line.unit} · {share.amount.toLocaleString('ar-SA', { minimumFractionDigits: 2 })} ريال قبل الضريبة
          </li>)}
        </ul>
      )}
    </details>
  )
}
