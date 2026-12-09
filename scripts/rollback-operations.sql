-- Emergency containment for the operations release. Preserve orders and audit history.
-- Restore the previous UI deployment dpl_9By9CF72ZxPdEUziskoVNsvwZLGx.
begin;
set local lock_timeout = '3s';
revoke execute on function public.wathiq_operations_change(uuid,text,bigint,jsonb) from authenticated;
revoke select on public.operations_orders, public.operations_workflows, public.operations_costs from authenticated;
-- Keep cross-module protections for any claims that have already been entered.
do $$
begin
  if not exists (select 1 from public.operations_orders) then
    drop trigger if exists operations_guard_finance_invoice on public.finance_invoices;
    drop trigger if exists operations_guard_project_extract on public.project_extracts;
    drop trigger if exists operations_guard_project_order_number on public.projects;
    drop index if exists public.operations_finance_invoice_claim_idx;
  end if;
end $$;
commit;
