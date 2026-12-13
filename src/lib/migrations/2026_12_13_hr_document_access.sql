begin;

create function public.wathiq_hr_document_access(p_tenant uuid,p_reports_only boolean)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists (
    select 1 from public.employees a
    where a.tenant_id=p_tenant and a.id=public.wathiq_current_employee_id(p_tenant)
      and (a.is_tenant_owner or a.role in ('مدير عام','مدير الموارد البشرية')
        or a.permissions ?| array['hr','employees']
        or (p_reports_only and a.permissions ? 'reports'))
  )
$$;
revoke all on function public.wathiq_hr_document_access(uuid,boolean) from public,anon,authenticated;
grant execute on function public.wathiq_hr_document_access(uuid,boolean) to authenticated;

alter table public.hr_documents enable row level security;
revoke all on public.hr_documents from public,anon;
create policy hr_documents_authorized_read on public.hr_documents as restrictive for select to authenticated
  using (public.wathiq_hr_document_access(tenant_id,false));
create policy hr_documents_authorized_insert on public.hr_documents as restrictive for insert to authenticated
  with check (public.wathiq_hr_document_access(tenant_id,false) and exists (
    select 1 from public.hr_employees e where e.id=hr_documents.employee_id and e.tenant_id=hr_documents.tenant_id
  ));
create policy hr_documents_authorized_update on public.hr_documents as restrictive for update to authenticated
  using (public.wathiq_hr_document_access(tenant_id,false))
  with check (public.wathiq_hr_document_access(tenant_id,false) and exists (
    select 1 from public.hr_employees e where e.id=hr_documents.employee_id and e.tenant_id=hr_documents.tenant_id
  ));
create policy hr_documents_authorized_delete on public.hr_documents as restrictive for delete to authenticated
  using (public.wathiq_hr_document_access(tenant_id,false));

create function public.wathiq_hr_document_expiries(p_tenant uuid,p_window integer)
returns table(name text,employee_number text,doc_type text,expiry_date date,days_left integer)
language plpgsql stable security definer set search_path=''
as $$
declare v_today date:=(now() at time zone 'Asia/Riyadh')::date;
begin
  if not public.wathiq_hr_document_access(p_tenant,true) then raise insufficient_privilege; end if;
  if p_window is null or p_window not between 1 and 366 then
    raise exception 'Expiry window must be between 1 and 366 days' using errcode='22023';
  end if;
  return query
  with expiries as (
    select e.name,e.employee_number::text,d.doc_type,d.expiry_date
    from public.hr_documents d join public.hr_employees e on e.id=d.employee_id and e.tenant_id=d.tenant_id
    where d.tenant_id=p_tenant and d.expiry_date<=v_today+p_window
    union all
    select e.name,e.employee_number::text,p.kind,p.expires
    from public.hr_employees e
    cross join lateral (values ('إقامة'::text,e.iqama_expiry,e.iqama_number),
      ('جواز سفر'::text,case when e.nationality is distinct from 'سعودي' then e.passport_expiry end,e.passport_number)) p(kind,expires,reference)
    where e.tenant_id=p_tenant and e.is_active and p.expires<=v_today+p_window
      and not exists (select 1 from public.hr_documents d where d.tenant_id=p_tenant and d.employee_id=e.id
        and d.doc_type=p.kind and d.expiry_date=p.expires and d.doc_number is not distinct from p.reference)
  ) select x.name,x.employee_number,x.doc_type,x.expiry_date,x.expiry_date-v_today
    from expiries x order by x.expiry_date,x.name,x.doc_type,x.employee_number;
end;
$$;
revoke all on function public.wathiq_hr_document_expiries(uuid,integer) from public,anon,authenticated;
grant execute on function public.wathiq_hr_document_expiries(uuid,integer) to authenticated;

commit;
