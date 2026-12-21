-- An incomplete previous day must not block today's check-in.
create or replace function public.wathiq_self_attendance_punch(p_tenant uuid,p_action text,p_lat numeric default null,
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
      and a.date=v_local::date)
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
