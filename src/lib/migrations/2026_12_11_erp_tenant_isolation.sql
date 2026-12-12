begin;

create or replace function public.wathiq_erp_session_tenant()
returns text
language plpgsql stable security invoker
set search_path = ''
as $function$
declare
  v_tenant text := auth.jwt()->'app_metadata'->>'tenant_id';
begin
  if v_tenant is null or v_tenant !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
    return null;
  end if;
  if public.wathiq_current_employee_id(v_tenant::uuid) is null then
    return null;
  end if;
  return v_tenant;
end;
$function$;

revoke all on function public.wathiq_erp_session_tenant() from public, anon;
grant execute on function public.wathiq_erp_session_tenant() to authenticated;

-- Preserve existing policies for deployments where RLS is already configured.
-- Replace the previous unrestricted authenticated access with a tenant boundary.
-- Feature and branch permissions remain governed by the application's existing controls.
do $migration$
declare
  target record;
  relation_id regclass;
  predicate text;
begin
  for target in select * from (values
    ('employees', null, null),
    ('finance_accounts', null, null),
    ('finance_cash_accounts', null, null),
    ('finance_credit_notes', null, null),
    ('finance_debit_notes', null, null),
    ('finance_expenses', null, null),
    ('finance_fiscal_periods', null, null),
    ('finance_invoice_items', 'finance_invoices', 'invoice_id'),
    ('finance_invoices', null, null),
    ('finance_journal_entries', null, null),
    ('finance_journal_lines', 'finance_journal_entries', 'entry_id'),
    ('finance_purchase_order_items', 'finance_purchase_orders', 'po_id'),
    ('finance_purchase_orders', null, null),
    ('finance_purchase_returns', null, null),
    ('finance_treasury', null, null),
    ('finance_vendor_invoice_items', 'finance_vendor_invoices', 'invoice_id'),
    ('finance_vendor_invoices', null, null),
    ('fleet_fuel_logs', null, null),
    ('fleet_units', null, null),
    ('fleet_work_orders', null, null),
    ('hr_departments', null, null),
    ('hr_employees', null, null),
    ('hr_leave_compensations', null, null),
    ('hr_leaves', null, null),
    ('hr_payroll', null, null),
    ('hr_payroll_runs', null, null),
    ('hr_settlements', null, null),
    ('hr_terminations', null, null),
    ('project_extracts', null, null)
  ) as tables(table_name, parent_name, foreign_key)
  loop
    relation_id := to_regclass(format('public.%I', target.table_name));
    if relation_id is null or (select relrowsecurity from pg_class where oid = relation_id) then
      continue;
    end if;

    if target.parent_name is null then
      predicate := 'tenant_id::text = (select public.wathiq_erp_session_tenant())';
    else
      predicate := format(
        'exists (select 1 from public.%I owner_row where owner_row.id = %I.%I
          and owner_row.tenant_id::text = (select public.wathiq_erp_session_tenant()))',
        target.parent_name, target.table_name, target.foreign_key
      );
    end if;

    execute format('alter table public.%I enable row level security', target.table_name);
    execute format(
      'create policy wathiq_authenticated_tenant on public.%I for all to authenticated using (%s) with check (%s)',
      target.table_name, predicate, predicate
    );
    execute format(
      'create policy wathiq_tenant_boundary on public.%I as restrictive for all to authenticated using (%s) with check (%s)',
      target.table_name, predicate, predicate
    );
  end loop;
end
$migration$;

commit;
