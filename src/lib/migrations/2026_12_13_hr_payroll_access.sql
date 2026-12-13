begin;

create function public.wathiq_payroll_access(p_tenant uuid, p_read_only boolean)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.employees actor
    where actor.id = public.wathiq_current_employee_id(p_tenant) and actor.tenant_id = p_tenant
      and (actor.role in ('مدير عام', 'مدير الموارد البشرية')
        or to_jsonb(actor.permissions) ?| array['hr', 'employees', 'finance']
        or (p_read_only and to_jsonb(actor.permissions) ? 'reports'))
  )
$$;
revoke all on function public.wathiq_payroll_access(uuid, boolean) from public, anon;
grant execute on function public.wathiq_payroll_access(uuid, boolean) to authenticated;

alter table public.hr_payroll enable row level security;
create policy payroll_authorized_read on public.hr_payroll as restrictive for select to authenticated
using (
  public.wathiq_payroll_access(tenant_id, true)
  or (status in ('معتمد', 'مدفوع', 'موافق') and exists (
    select 1 from public.hr_employees h join public.employees actor on actor.tenant_id = h.tenant_id
    where h.tenant_id = hr_payroll.tenant_id and h.id = hr_payroll.employee_id
      and h.is_active is true and actor.id = public.wathiq_current_employee_id(h.tenant_id)
      and (h.employee_id = actor.id or (h.employee_id is null and actor.hr_employee_id = h.id))
  ))
);
create policy payroll_authorized_insert on public.hr_payroll as restrictive for insert to authenticated
with check (public.wathiq_payroll_access(tenant_id, false));
create policy payroll_authorized_update on public.hr_payroll as restrictive for update to authenticated
using (public.wathiq_payroll_access(tenant_id, false)) with check (public.wathiq_payroll_access(tenant_id, false));
create policy payroll_authorized_delete on public.hr_payroll as restrictive for delete to authenticated
using (public.wathiq_payroll_access(tenant_id, false));

commit;
