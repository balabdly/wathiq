begin;

create table public.hr_attendance_audit (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  attendance_id integer not null,
  employee_id integer not null,
  actor_id bigint not null,
  recorded_at timestamptz not null default clock_timestamp(),
  source text not null check(source in ('self_service','manual')),
  action text not null check(action in ('check_in','check_out','create','correct')),
  device text check(device in ('mobile','desktop')),
  reason text,
  previous_record jsonb,
  current_record jsonb not null,
  latitude numeric(8,5),
  longitude numeric(8,5),
  accuracy_m numeric(12,2)
);
create index hr_attendance_audit_record on public.hr_attendance_audit(tenant_id,attendance_id,id);
alter table public.hr_attendance_audit enable row level security;
revoke all on public.hr_attendance_audit from public,anon,authenticated;

create function public.wathiq_attendance_hr_access(p_tenant uuid,p_write boolean)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(select 1 from public.employees e where e.tenant_id=p_tenant
    and e.id=public.wathiq_current_employee_id(p_tenant)
    and (e.is_tenant_owner or e.role in ('مدير عام','مدير الموارد البشرية')
      or e.permissions ?| array['hr','employees','attendance_edit']
      or (not p_write and e.permissions ? 'attendance_view')))
$$;

create function public.wathiq_attendance_own_employee(p_tenant uuid)
returns integer language sql stable security definer set search_path=''
as $$
  select h.id from public.hr_employees h join public.employees e on e.tenant_id=h.tenant_id
  where h.tenant_id=p_tenant and h.is_active and e.id=public.wathiq_current_employee_id(p_tenant)
    and (h.employee_id=e.id or (h.employee_id is null and e.hr_employee_id=h.id))
  order by (h.employee_id=e.id) desc nulls last,h.id limit 1
$$;

alter table public.hr_attendance enable row level security;
revoke all on public.hr_attendance from public,anon;
create policy hr_attendance_authorized_read on public.hr_attendance as restrictive for select to authenticated
using (
  public.wathiq_attendance_hr_access(tenant_id,false)
  or employee_id=public.wathiq_attendance_own_employee(tenant_id)
  or exists(select 1 from public.employees e where e.tenant_id=hr_attendance.tenant_id
    and e.id=public.wathiq_current_employee_id(hr_attendance.tenant_id) and e.permissions ?| array['reports','finance'])
);
create policy hr_attendance_authorized_insert on public.hr_attendance as restrictive for insert to authenticated
with check(public.wathiq_attendance_hr_access(tenant_id,true));
create policy hr_attendance_authorized_update on public.hr_attendance as restrictive for update to authenticated
using(public.wathiq_attendance_hr_access(tenant_id,true)) with check(public.wathiq_attendance_hr_access(tenant_id,true));
create policy hr_attendance_preserve_records on public.hr_attendance as restrictive for delete to authenticated using(false);

create function public.wathiq_attendance_capture()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
  actor bigint:=public.wathiq_current_employee_id(new.tenant_id);
  self_source text:=nullif(current_setting('wathiq.attendance_action',true),'');
  v_reason text;
begin
  if auth.uid() is null then return new; end if;
  if actor is null or (self_source is null and not public.wathiq_attendance_hr_access(new.tenant_id,true))
    then raise insufficient_privilege; end if;
  if not exists(select 1 from public.hr_employees e where e.id=new.employee_id and e.tenant_id=new.tenant_id)
    then raise insufficient_privilege; end if;
  if new.branch_id is not null and not exists(select 1 from public.branches b where b.id=new.branch_id and b.tenant_id=new.tenant_id)
    then raise insufficient_privilege; end if;
  if new.project_id is not null and not exists(select 1 from public.projects p where p.id=new.project_id and p.tenant_id=new.tenant_id)
    then raise insufficient_privilege; end if;
  if tg_op='UPDATE' and (new.id,new.tenant_id,new.employee_id,new.date) is distinct from (old.id,old.tenant_id,old.employee_id,old.date)
    then raise exception 'Attendance record identity is locked' using errcode='23514'; end if;
  if tg_op='UPDATE' and to_jsonb(new)=to_jsonb(old) then return new; end if;
  if tg_op='INSERT' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wathiq:attendance:'||new.tenant_id::text||':'||new.employee_id,0));
  end if;
  if tg_op='INSERT' and exists(select 1 from public.hr_attendance a
    where a.tenant_id=new.tenant_id and a.employee_id=new.employee_id and a.date=new.date)
    then raise exception 'Attendance record already exists' using errcode='23505'; end if;
  if exists(select 1 from public.hr_payroll p where p.tenant_id=new.tenant_id and p.employee_id=new.employee_id
    and p.year=extract(year from new.date) and p.month=extract(month from new.date)
    and p.status in ('معتمد','مدفوع','موافق','مرحّل للمالية','approved','paid'))
    then raise exception 'The payroll period is locked' using errcode='55000'; end if;
  if self_source is null then
    v_reason:=nullif(btrim(new.notes),'');
    if v_reason is null or length(v_reason)>1000 then raise exception 'A reason is required for manual attendance' using errcode='23514'; end if;
    if new.check_out is not null and (new.check_in is null or new.check_in=new.check_out)
      then raise exception 'Check-out must follow check-in' using errcode='23514'; end if;
    if (new.check_in is not null and new.date+new.check_in>(clock_timestamp() at time zone 'Asia/Riyadh'))
      or (new.check_out is not null and new.date+new.check_out+
        case when new.check_out<new.check_in then interval '1 day' else interval '0 day' end
        >(clock_timestamp() at time zone 'Asia/Riyadh')) then
      raise exception 'Attendance cannot be entered in the future' using errcode='23514';
    end if;
    if new.check_in is not null then
      if new.check_out is null then new.hours_worked:=null;
      else new.hours_worked:=round(extract(epoch from (
        new.check_out-new.check_in+case when new.check_out<new.check_in then interval '1 day' else interval '0 day' end
      ))/3600,2);
      end if;
    end if;
  end if;
  return new;
end;
$$;

create function public.wathiq_attendance_write_audit()
returns trigger language plpgsql security definer set search_path=''
as $$
declare self_source text:=nullif(current_setting('wathiq.attendance_action',true),'');
begin
  if auth.uid() is null then return new; end if;
  if tg_op='UPDATE' and to_jsonb(new)=to_jsonb(old) then return new; end if;
  insert into public.hr_attendance_audit(tenant_id,attendance_id,employee_id,actor_id,source,action,device,reason,
    previous_record,current_record,latitude,longitude,accuracy_m)
  values(new.tenant_id,new.id,new.employee_id,public.wathiq_current_employee_id(new.tenant_id),
    case when self_source is null then 'manual' else 'self_service' end,
    coalesce(self_source,case when tg_op='INSERT' then 'create' else 'correct' end),
    case when self_source is not null then nullif(current_setting('wathiq.attendance_device',true),'') end,
    case when self_source is null then new.notes end,
    case when tg_op='UPDATE' then to_jsonb(old) end,to_jsonb(new),
    case when self_source is not null then nullif(current_setting('wathiq.attendance_lat',true),'')::numeric end,
    case when self_source is not null then nullif(current_setting('wathiq.attendance_lon',true),'')::numeric end,
    case when self_source is not null then nullif(current_setting('wathiq.attendance_accuracy',true),'')::numeric end);
  return new;
end;
$$;
create trigger hr_attendance_capture before insert or update on public.hr_attendance
for each row execute function public.wathiq_attendance_capture();
create trigger hr_attendance_audit_write after insert or update on public.hr_attendance
for each row execute function public.wathiq_attendance_write_audit();

create function public.wathiq_self_attendance_punch(p_tenant uuid,p_action text,p_lat numeric default null,
  p_lon numeric default null,p_accuracy numeric default null,p_device text default null)
returns integer language plpgsql security definer set search_path=''
as $$
declare
  v_employee integer:=public.wathiq_attendance_own_employee(p_tenant);
  v_local timestamp:=clock_timestamp() at time zone 'Asia/Riyadh';
  r public.hr_attendance;
  n integer;
begin
  if v_employee is null or auth.uid() is null or not exists (
    select 1 from public.employees e where e.tenant_id=p_tenant and e.id=public.wathiq_current_employee_id(p_tenant)
      and (e.is_tenant_owner or e.role='مدير عام' or e.permissions ?| array['hr_self','hr','employees'])
  ) then raise insufficient_privilege; end if;
  if p_action is null or p_action not in ('check_in','check_out') or p_device not in ('mobile','desktop') then raise invalid_parameter_value; end if;
  if (p_lat is null) <> (p_lon is null) or (p_lat is not null and (p_lat not between -90 and 90 or p_lon not between -180 and 180))
    or (p_accuracy is not null and (p_lat is null or p_accuracy not between 0 and 1000000))
    then raise invalid_parameter_value; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wathiq:attendance:'||p_tenant::text||':'||v_employee,0));
  perform set_config('wathiq.attendance_action',p_action,true);
  perform set_config('wathiq.attendance_device',coalesce(p_device,''),true);
  perform set_config('wathiq.attendance_lat',coalesce(p_lat::text,''),true);
  perform set_config('wathiq.attendance_lon',coalesce(p_lon::text,''),true);
  perform set_config('wathiq.attendance_accuracy',coalesce(p_accuracy::text,''),true);
  if p_action='check_in' then
    if exists(select 1 from public.hr_attendance a where a.tenant_id=p_tenant and a.employee_id=v_employee
      and (a.date=v_local::date or (a.date=v_local::date-1 and a.check_in is not null and a.check_out is null
        and v_local-(a.date+a.check_in)<interval '24 hours')))
      then raise exception 'There is an existing attendance record' using errcode='23505'; end if;
    insert into public.hr_attendance(tenant_id,employee_id,date,status,check_in,branch_id)
      select p_tenant,v_employee,v_local::date,'حضور',v_local::time,e.branch_id
      from public.hr_employees e where e.id=v_employee and e.tenant_id=p_tenant returning id into n;
  else
    select * into r from public.hr_attendance a where a.tenant_id=p_tenant and a.employee_id=v_employee
      and a.date in (v_local::date,v_local::date-1) and a.check_in is not null and a.check_out is null and a.status='حضور'
      and v_local>a.date+a.check_in and v_local-(a.date+a.check_in)<interval '24 hours'
      order by a.date desc,a.id desc limit 1 for update;
    if not found then raise exception 'No open attendance in the last 24 hours' using errcode='22023'; end if;
    update public.hr_attendance set check_out=v_local::time,
      hours_worked=round(extract(epoch from(v_local-(r.date+r.check_in)))/3600,2)
      where id=r.id returning id into n;
  end if;
  perform set_config('wathiq.attendance_action','',true);
  return n;
end;
$$;

create function public.wathiq_attendance_history(p_tenant uuid,p_record integer)
returns table(action text,source text,device text,recorded_at timestamptz,actor_name text,reason text,latitude numeric,
  longitude numeric,accuracy_m numeric,previous_record jsonb,current_record jsonb)
language plpgsql stable security definer set search_path=''
as $$
declare v_hr boolean:=public.wathiq_attendance_hr_access(p_tenant,false);
begin
  if not exists(select 1 from public.hr_attendance r where r.tenant_id=p_tenant and r.id=p_record
    and (v_hr or r.employee_id=public.wathiq_attendance_own_employee(p_tenant))) then raise insufficient_privilege; end if;
  return query select a.action,a.source,a.device,a.recorded_at,case when v_hr then e.name end,
    case when v_hr then a.reason end,a.latitude,a.longitude,a.accuracy_m,
    case when v_hr then a.previous_record end,case when v_hr then a.current_record end
    from public.hr_attendance_audit a left join public.employees e on e.id=a.actor_id and e.tenant_id=a.tenant_id
    where a.tenant_id=p_tenant and a.attendance_id=p_record order by a.id desc;
end;
$$;

revoke all on function public.wathiq_attendance_hr_access(uuid,boolean),public.wathiq_attendance_own_employee(uuid),
  public.wathiq_attendance_capture(),public.wathiq_attendance_write_audit(),
  public.wathiq_self_attendance_punch(uuid,text,numeric,numeric,numeric,text),public.wathiq_attendance_history(uuid,integer)
  from public,anon,authenticated;
grant execute on function public.wathiq_attendance_hr_access(uuid,boolean),public.wathiq_attendance_own_employee(uuid),
  public.wathiq_self_attendance_punch(uuid,text,numeric,numeric,numeric,text),public.wathiq_attendance_history(uuid,integer) to authenticated;

commit;
