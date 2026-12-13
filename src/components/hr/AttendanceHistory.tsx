'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

type Snapshot = { check_in?: string | null; check_out?: string | null; status?: string }
type Event = {
  action: string; source: string; recorded_at: string; actor_name?: string; reason?: string
  device?: string
  latitude: number | null; longitude: number | null; accuracy_m: number | null
  previous_record?: Snapshot; current_record?: Snapshot
}
const labels: Record<string,string> = { check_in:'حضور',check_out:'انصراف',create:'إدخال سجل',correct:'تصحيح سجل' }
const dateTime = new Intl.DateTimeFormat('ar-SA', { calendar:'gregory', dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Riyadh' })

export default function AttendanceHistory({ tenant, record, onClose }: { tenant:string; record:number; onClose:()=>void }) {
  const [result,setResult]=useState<{rows:Event[];failed:boolean}|null>(null)
  useEffect(()=>{
    const controller=new AbortController()
    void supabase.rpc('wathiq_attendance_history',{p_tenant:tenant,p_record:record}).abortSignal(controller.signal)
      .then(({data,error})=>{
        if(!controller.signal.aborted) setResult({rows:Array.isArray(data)?data:[],failed:Boolean(error)})
      })
    return ()=>controller.abort()
  },[tenant,record])
  return <section className="card space-y-3" style={{padding:16}}>
    <div style={{display:'flex',justifyContent:'space-between',gap:8}}>
      <h2>سجل الحركة والموقع</h2>
      <button className="btn btn-ghost" onClick={onClose}>إغلاق</button>
    </div>
    {!result?<p role="status">جاري تحميل التفاصيل…</p>:result.failed?<p role="alert">تعذّر عرض تفاصيل السجل.</p>
      :!result.rows.length?<p>لا توجد حركة موثّقة لهذا السجل.</p>:<ul className="space-y-3">
        {result.rows.map((event,i)=><li key={i} style={{borderBottom:'1px solid var(--border)',paddingBottom:10}}>
          <strong>{labels[event.action] ?? event.action} · {event.source==='manual'?'يدوي':event.device==='mobile'?'الجوال':event.device==='desktop'?'الكمبيوتر':'الخدمة الذاتية'}</strong>
          <p>وقت التسجيل: {dateTime.format(new Date(event.recorded_at))}{event.actor_name&&' · '+event.actor_name}</p>
          {event.reason&&<p>السبب: {event.reason}</p>}
          {event.current_record&&<p>الحضور {event.current_record.check_in??'—'} · الانصراف {event.current_record.check_out??'—'} · {event.current_record.status}</p>}
          {event.previous_record&&<p>قبل التعديل: الحضور {event.previous_record.check_in??'—'} · الانصراف {event.previous_record.check_out??'—'} · {event.previous_record.status}</p>}
          {event.source==='self_service'&&(event.latitude==null||event.longitude==null?<p>الموقع غير متاح</p>:
            <p><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.latitude+','+event.longitude)}`}
              target="_blank" rel="noreferrer">عرض موقع التسجيل على الخريطة</a>
              {event.accuracy_m!=null&&' · الدقة نحو '+Math.round(event.accuracy_m)+' م'}</p>)}
        </li>)}
      </ul>}
  </section>
}
