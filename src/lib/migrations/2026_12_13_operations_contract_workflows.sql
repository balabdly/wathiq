begin;

alter table public.operations_teams
  add column service_kind text not null default 'emergency_team'
    check (service_kind in ('emergency_team','client_equipment_driver','fault_dispatch_technician')),
  add column contract_id bigint references public.framework_contracts(id),
  add column service_reference text;
alter table public.operations_team_assignments
  add column member_role text check (member_role in ('primary','substitute')),
  add column company_bears_fleet_cost boolean not null default true;

-- Keep the existing assignment and period validations behind the extended RPC.
alter function public.wathiq_operations_team_change(uuid,text,bigint,jsonb) rename to wathiq_operations_team_change_legacy;
revoke all on function public.wathiq_operations_team_change_legacy(uuid,text,bigint,jsonb) from public, anon, authenticated;

create function public.wathiq_operations_team_change(p_tenant uuid, p_action text, p_team bigint, p_data jsonb)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  v_id bigint;
  v_kind text := coalesce(nullif(p_data->>'service_kind',''),'emergency_team');
  v_contract bigint := nullif(p_data->>'contract','')::bigint;
  v_reference text := nullif(btrim(p_data->>'service_reference'),'');
  v_role text := nullif(p_data->>'member_role','');
  v_team public.operations_teams;
  v_order public.operations_orders;
  v_adjustment numeric := nullif(p_data->>'deduction','')::numeric;
  v_start date;
  v_end date;
begin
  if public.wathiq_operations_access(p_tenant) is distinct from 'edit' then
    raise exception 'Operations edit required' using errcode='42501';
  end if;
  if p_action = 'create' and (p_data ? 'contract' or p_data ? 'service_kind') then
    if v_kind not in ('emergency_team','client_equipment_driver','fault_dispatch_technician') or v_reference is null
      or length(v_reference)>200 or not exists (
        select 1 from public.framework_contracts c where c.id=v_contract and c.tenant_id=p_tenant and c.is_active
      ) then raise exception 'Select the contract and service reference' using errcode='23514'; end if;
  end if;
  if p_action = 'assign' and v_role is not null and nullif(p_data->>'employee','') is null then
    raise exception 'Only employee assignments have a role' using errcode='23514';
  end if;
  if p_action = 'link_period' then
    select * into strict v_team from public.operations_teams t where t.id=p_team and t.tenant_id=p_tenant for update;
    select * into strict v_order from public.operations_orders o where o.id=(p_data->>'order')::bigint and o.tenant_id=p_tenant for update;
    if v_team.contract_id is not null and v_order.contract_id is distinct from v_team.contract_id then
      raise exception 'Order and service contracts must match' using errcode='23514';
    end if;
    if exists(select 1 from public.operations_scope_items i where i.order_id=v_order.id) then
      raise exception 'Fixed service and unit-price work require separate orders' using errcode='23514';
    end if;
    v_start := (p_data->>'start')::date;
    v_end := (p_data->>'end')::date;
    if v_team.contract_id is not null and (v_start <> date_trunc('month',v_start)::date
      or v_end <> (date_trunc('month',v_start)+interval '1 month - 1 day')::date) then
      raise exception 'Select a full calendar month and record any approved deduction' using errcode='23514';
    end if;
    if v_adjustment is not null and (v_adjustment < 0 or v_adjustment >= v_team.fixed_amount or
       v_adjustment <> round(v_adjustment,2) or (v_adjustment > 0 and nullif(btrim(p_data->>'adjustment_reference'),'') is null)) then
      raise exception 'Provide a valid deduction and client reference' using errcode='23514';
    end if;
  end if;

  v_id := public.wathiq_operations_team_change_legacy(p_tenant,p_action,p_team,p_data);
  if p_action='create' then
    update public.operations_teams set service_kind=v_kind,contract_id=v_contract,service_reference=v_reference where id=v_id;
  elsif p_action='assign' then
    update public.operations_team_assignments set member_role=v_role,
      company_bears_fleet_cost=coalesce((p_data->>'company_bears_cost')::boolean,true) where id=v_id;
  elsif p_action='link_period' and v_adjustment is not null then
    update public.operations_orders set fixed_period_amount=v_team.fixed_amount-v_adjustment where id=v_id;
  end if;
  return v_id;
end;
$$;
revoke all on function public.wathiq_operations_team_change(uuid,text,bigint,jsonb) from public,anon;
grant execute on function public.wathiq_operations_team_change(uuid,text,bigint,jsonb) to authenticated;

alter table public.operations_scope_items
  add column client_approved_quantity numeric(14,3),
  add column client_pending_quantity numeric(14,3),
  add column client_reference text,
  add column variance_reason text,
  add column performer_id bigint references public.hr_employees(id),
  add column task_reference text,
  add column carried_from bigint references public.operations_scope_items(id),
  add constraint operations_scope_client_quantity_check check (
    (client_approved_quantity is null and client_pending_quantity is null)
    or (actual_quantity is not null and client_approved_quantity >= 0 and client_pending_quantity >= 0
      and client_approved_quantity + client_pending_quantity <= actual_quantity
      and client_approved_quantity is not null and client_pending_quantity is not null)
  );
create unique index operations_scope_one_carry on public.operations_scope_items(carried_from) where carried_from is not null;

alter function public.wathiq_operations_scope_change(uuid,bigint,text,bigint,jsonb) rename to wathiq_operations_scope_change_legacy;
revoke all on function public.wathiq_operations_scope_change_legacy(uuid,bigint,text,bigint,jsonb) from public,anon,authenticated;

create function public.wathiq_operations_scope_change(p_tenant uuid,p_order bigint,p_action text,p_item bigint,p_data jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  o public.operations_orders;
  i public.operations_scope_items;
  source_order public.operations_orders;
  v_actor bigint := public.wathiq_current_employee_id(p_tenant);
  v_worker bigint := nullif(p_data->>'worker','')::bigint;
  v_qty numeric := nullif(p_data->>'quantity','')::numeric;
  v_pending numeric := nullif(p_data->>'pending','')::numeric;
  v_ref text := nullif(btrim(p_data->>'reference'),'');
  v_reason text := nullif(btrim(p_data->>'reason'),'');
begin
  if v_actor is null or public.wathiq_operations_access(p_tenant) is null then
    raise exception 'Operations access required' using errcode='42501';
  end if;
  if p_action in ('client_review','carry') then
    -- Serialize transfers with the source item's scope and approval changes.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wathiq:scope-review:' || p_tenant::text,0));
  end if;
  select * into strict o from public.operations_orders x where x.id=p_order and x.tenant_id=p_tenant for update;
  if o.team_id is not null or o.execution_status='cancelled' or o.work_type='inspection'
    or o.claim_status not in ('none','returned') then
    raise exception 'This order cannot receive unit work changes' using errcode='23514';
  end if;

  if p_action='client_review' then
    if public.wathiq_operations_access(p_tenant) is distinct from 'edit'
      and public.wathiq_operations_finance_access(p_tenant) is distinct from true then
      raise exception 'Operations edit or finance required' using errcode='42501';
    end if;
    select * into strict i from public.operations_scope_items s
      where s.id=p_item and s.tenant_id=p_tenant and s.order_id=p_order for update;
    if exists(select 1 from public.operations_scope_items next where next.carried_from=i.id) then
      raise exception 'Transferred review is locked' using errcode='23514';
    end if;
    if i.actual_quantity is null or not i.approved or v_qty is null or v_pending is null
      or v_qty < 0 or v_pending < 0 or v_qty+v_pending > i.actual_quantity
      or v_qty<>round(v_qty,3) or v_pending<>round(v_pending,3)
      or v_ref is null or (v_qty<i.actual_quantity and v_reason is null) then
      raise exception 'Provide customer reference and reconciled quantities' using errcode='23514';
    end if;
    update public.operations_scope_items set client_approved_quantity=v_qty,client_pending_quantity=v_pending,
      client_reference=v_ref,variance_reason=v_reason where id=i.id;
  elsif p_action='carry' then
    if public.wathiq_operations_access(p_tenant) is distinct from 'edit' then raise insufficient_privilege; end if;
    select * into strict i from public.operations_scope_items s where s.id=p_item and s.tenant_id=p_tenant for update;
    select * into strict source_order from public.operations_orders x where x.id=i.order_id and x.tenant_id=p_tenant for update;
    if source_order.id=p_order or (source_order.claim_status<>'approved' and not (
        source_order.claim_status in ('none','returned') and source_order.execution_status in ('accepted','closed')
        and not exists (select 1 from public.operations_scope_items x where x.order_id=source_order.id
          and (x.client_approved_quantity is null or x.client_approved_quantity>0))
      ))
      or source_order.contract_id is null or source_order.contract_id is distinct from o.contract_id
      or coalesce(i.client_pending_quantity,0)<=0 or i.unit_price is null or o.execution_status='closed' then
      raise exception 'Only approved claims with pending work from the same contract can be carried' using errcode='23514';
    end if;
    insert into public.operations_scope_items
      (order_id,tenant_id,boq_item_id,item_code,description,unit,unit_price,estimated_quantity,actual_quantity,approved,created_by,
       performer_id,task_reference,carried_from)
    values(p_order,p_tenant,i.boq_item_id,i.item_code,i.description,i.unit,i.unit_price,i.client_pending_quantity,
      i.client_pending_quantity,true,v_actor,i.performer_id,i.task_reference,i.id)
    on conflict (carried_from) where carried_from is not null do nothing;
    if not found then raise exception 'Pending quantity already carried' using errcode='23505'; end if;
  else
    if p_action='actual' and exists (select 1 from public.operations_scope_items s where s.id=p_item and s.order_id=p_order
      and (s.client_reference is not null or s.carried_from is not null)) then
      raise exception 'Reviewed or carried execution is locked' using errcode='23514';
    end if;
    if v_worker is not null and not exists(select 1 from public.hr_employees e where e.tenant_id=p_tenant and e.id=v_worker) then
      raise exception 'Invalid technician' using errcode='23514';
    end if;
    perform public.wathiq_operations_scope_change_legacy(p_tenant,p_order,p_action,p_item,p_data);
    if p_action='actual' then
      update public.operations_scope_items set performer_id=v_worker, task_reference=nullif(btrim(p_data->>'task'),'') where id=p_item and order_id=p_order;
    end if;
    return;
  end if;
  insert into public.operations_history(tenant_id,order_id,employee_id,auth_user_id,action,detail)
  values(p_tenant,p_order,v_actor,auth.uid(),'scope_' || p_action,p_data || jsonb_build_object('item',p_item));
end;
$$;
revoke all on function public.wathiq_operations_scope_change(uuid,bigint,text,bigint,jsonb) from public,anon;
grant execute on function public.wathiq_operations_scope_change(uuid,bigint,text,bigint,jsonb) to authenticated;

create function public.wathiq_operations_contract_claim_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_total numeric;
begin
  if new.team_id is not null and exists (select 1 from public.operations_teams t
    where t.id=new.team_id and t.contract_id is not null and t.contract_id is distinct from new.contract_id) then
    raise exception 'Linked service requires its contract' using errcode='23514';
  end if;
  if new.claim_status='submitted' and old.claim_status is distinct from 'submitted' and new.team_id is null
    and exists (select 1 from public.operations_scope_items i where i.order_id=new.id and i.boq_item_id is not null) then
    if exists (select 1 from public.operations_scope_items i where i.order_id=new.id and
      (i.client_approved_quantity is null or (i.client_approved_quantity>0 and i.unit_price is null))) then
      raise exception 'Reconcile all quantities and confirm priced work before claiming' using errcode='23514';
    end if;
    select sum(round(i.client_approved_quantity*i.unit_price,2)) into v_total
      from public.operations_scope_items i where i.order_id=new.id;
    if new.claim_amount is distinct from v_total then
      raise exception 'Claim must match customer-approved quantities at contract rates' using errcode='23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.wathiq_operations_contract_claim_guard() from public,anon,authenticated;
create trigger operations_contract_claim_guard before update on public.operations_orders
for each row execute function public.wathiq_operations_contract_claim_guard();

create or replace function public.wathiq_operations_scope_claim_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.team_id is null and new.requires_scope_review and new.work_type <> 'inspection' and new.contract_id is not null
    and ((new.execution_status = 'executing' and old.execution_status <> 'executing' and new.work_type <> 'emergency')
      or (new.claim_status = 'submitted' and old.claim_status <> 'submitted'))
    and not exists (select 1 from public.operations_scope_items where order_id = new.id)
  then raise exception 'Record maintenance scope before proceeding' using errcode = '22023'; end if;
  if new.work_type = 'inspection' and old.work_type <> 'inspection'
    and exists (select 1 from public.operations_scope_items where order_id = new.id)
  then raise exception 'Maintenance order already has scope items' using errcode = '22023'; end if;
  if new.team_id is null and new.claim_status = 'submitted' and old.claim_status <> 'submitted'
    and exists (select 1 from public.operations_scope_items
       where order_id = new.id and (not approved or actual_quantity is null))
  then raise exception 'Approve scope and record actual quantities before submitting' using errcode = '22023'; end if;
  if new.contract_id is distinct from old.contract_id
    and exists (select 1 from public.operations_scope_items where order_id = new.id and boq_item_id is not null)
  then raise exception 'Order scope is tied to the contract' using errcode = '22023'; end if;
  if old.execution_status = 'cancelled' then
    raise exception 'Cancelled order cannot be changed' using errcode = '22023';
  end if;
  return new;
end;
$$;

create or replace function public.wathiq_operations_team_margin(p_tenant uuid, p_order bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_order public.operations_orders;
  v_payroll numeric;
  v_missing bigint;
  v_fuel numeric;
  v_maintenance numeric;
  v_shared bigint;
  v_unassigned boolean;
  v_amount numeric;
  v_direct numeric;
begin
  if public.wathiq_operations_finance_access(p_tenant) is distinct from true then
    raise exception 'Finance approval authority required' using errcode = '42501';
  end if;
  select * into v_order from public.operations_orders where id = p_order and tenant_id = p_tenant and team_id is not null;
  if not found then raise exception 'Team period unavailable' using errcode = '22023'; end if;

  select not exists (select 1 from public.operations_team_assignments a where a.team_id=v_order.team_id
    and a.employee_id is not null and daterange(a.starts_on,a.ends_on,'[]') && daterange(v_order.period_start,v_order.period_end,'[]'))
    into v_unassigned;

  with allocated_days as (
    select a.employee_id, d.day::date as work_date,
      (select count(*) from public.operations_team_assignments other
       where other.tenant_id = p_tenant and other.employee_id = a.employee_id
         and other.starts_on <= d.day::date and (other.ends_on is null or other.ends_on >= d.day::date)) as shares
    from public.operations_team_assignments a
    cross join lateral generate_series(greatest(a.starts_on, v_order.period_start)::timestamp,
      least(coalesce(a.ends_on, v_order.period_end), v_order.period_end)::timestamp, interval '1 day') d(day)
    where a.team_id = v_order.team_id and a.employee_id is not null
  )
  select coalesce(sum((p.gross_salary + coalesce(p.gosi_employer_amount,0)) / extract(day from date_trunc('month', d.work_date) + interval '1 month - 1 day') / d.shares), 0),
    count(distinct (d.employee_id, date_trunc('month', d.work_date))) filter (where p.gross_salary is null)
    into v_payroll, v_missing
  from allocated_days d
  left join lateral (select gross_salary,gosi_employer_amount from public.hr_payroll
    where tenant_id = p_tenant and employee_id = d.employee_id
      and month = extract(month from d.work_date) and year = extract(year from d.work_date)
      and status in ('معتمد', 'مدفوع', 'approved', 'paid') order by id desc limit 1) p on true;

  with fleet_costs as (
    select unit_id, fill_date as cost_date, cost as amount, 'fuel' as kind from public.fleet_fuel_logs
      where tenant_id = p_tenant and fill_date between v_order.period_start and v_order.period_end
    union all
    select unit_id, (completed_at at time zone 'Asia/Riyadh')::date, total_cost, 'maintenance' from public.fleet_work_orders
      where tenant_id = p_tenant and status = 'مكتمل'
        and (completed_at at time zone 'Asia/Riyadh')::date between v_order.period_start and v_order.period_end
  )
  select coalesce(sum(c.amount) filter (where c.kind='fuel' and shares.count=1), 0),
    coalesce(sum(c.amount) filter (where c.kind='maintenance' and shares.count=1), 0),
    count(*) filter (where shares.count>1) into v_fuel,v_maintenance,v_shared
  from fleet_costs c
  cross join lateral (select count(*) from public.operations_team_assignments a
    where a.tenant_id = p_tenant and a.vehicle_id = c.unit_id and a.company_bears_fleet_cost and a.starts_on <= c.cost_date
      and (a.ends_on is null or a.ends_on >= c.cost_date)) shares
  where exists (select 1 from public.operations_team_assignments a where a.team_id = v_order.team_id
    and a.vehicle_id = c.unit_id and a.company_bears_fleet_cost and a.starts_on <= c.cost_date and (a.ends_on is null or a.ends_on >= c.cost_date));

  select coalesce(sum(amount), 0) into v_direct from public.operations_costs where order_id = p_order;
  v_amount := case when v_order.claim_status='approved' then v_order.claim_amount end;
  return jsonb_build_object('payroll', round(v_payroll, 2), 'fuel', round(v_fuel, 2), 'maintenance', round(v_maintenance, 2), 'direct', v_direct,
    'noPersonnel',v_unassigned,'sharedFleetEntries',v_shared,'missingPayrollMonths', v_missing, 'amount', v_amount,
    'margin', case when v_missing=0 and v_shared=0 and not v_unassigned then round(v_amount - v_payroll - v_fuel - v_maintenance - v_direct, 2) end);
end;
$$;


alter table public.finance_invoices add column operations_claim_order_id bigint unique references public.operations_orders(id);

create function public.wathiq_guard_operations_draft()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user not in ('authenticated','anon') then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if tg_op='DELETE' then
    if old.operations_claim_order_id is not null and old.status is distinct from 'مسودة' then
      raise exception 'An issued operations invoice cannot be deleted' using errcode='23514';
    end if;
    return old;
  end if;
  if tg_op='UPDATE' and old.operations_claim_order_id is not null then
    if (new.operations_claim_order_id,new.tenant_id,new.project_id,new.client_id,new.extract_ref,new.invoice_number,
        new.subtotal,new.vat_rate,new.vat_amount,new.total_amount) is distinct from
       (old.operations_claim_order_id,old.tenant_id,old.project_id,old.client_id,old.extract_ref,old.invoice_number,
        old.subtotal,old.vat_rate,old.vat_amount,old.total_amount) then
      raise exception 'Operations invoice identity and totals are locked' using errcode='23514';
    end if;
    return new;
  end if;
  if new.operations_claim_order_id is not null then raise insufficient_privilege; end if;
  return new;
end;
$$;
create trigger operations_draft_guard before insert or update or delete on public.finance_invoices
  for each row execute function public.wathiq_guard_operations_draft();

create function public.wathiq_guard_operations_draft_items()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if current_user in ('authenticated','anon') then
    if tg_op<>'INSERT' and exists(select 1 from public.finance_invoices i
      where i.id=old.invoice_id and i.operations_claim_order_id is not null) then
      raise exception 'Operations invoice lines are locked' using errcode='23514';
    end if;
    if tg_op<>'DELETE' and exists(select 1 from public.finance_invoices i
      where i.id=new.invoice_id and i.operations_claim_order_id is not null) then
      raise exception 'Operations invoice lines are locked' using errcode='23514';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger operations_draft_items_guard before insert or update or delete on public.finance_invoice_items
  for each row execute function public.wathiq_guard_operations_draft_items();
revoke all on function public.wathiq_guard_operations_draft(),public.wathiq_guard_operations_draft_items() from public,anon,authenticated;

create function public.wathiq_operations_invoice_draft(p_tenant uuid,p_order bigint,p_vat numeric)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  o public.operations_orders;
  c public.finance_clients;
  v_invoice integer;
  v_number text;
  v_vat numeric;
begin
  if public.wathiq_operations_finance_access(p_tenant) is distinct from true or not exists (
    select 1 from public.employees e where e.tenant_id=p_tenant and e.id=public.wathiq_current_employee_id(p_tenant)
      and (e.role='مدير عام' or e.permissions ? 'finance')
  ) then raise insufficient_privilege; end if;
  if p_vat is null or p_vat not in (0,15) then raise exception 'Select the applicable VAT rate' using errcode='23514'; end if;
  select * into strict o from public.operations_orders x where x.id=p_order and x.tenant_id=p_tenant for update;
  if o.claim_status<>'approved' or not public.wathiq_is_finance_approver(p_tenant,'operations_claim',o.claim_amount) then
    raise exception 'Approved claim and finance authority required' using errcode='42501';
  end if;
  select i.invoice_number into v_number from public.finance_invoices i where i.tenant_id=p_tenant::text and upper(btrim(i.extract_ref))=o.internal_ref;
  if found then return v_number; end if;
  if o.billing_status<>'unbilled' then raise exception 'Claim already billed' using errcode='23514'; end if;
  select f.* into c from public.framework_contracts k join public.finance_clients f on f.id=k.client_id
    where k.id=o.contract_id and k.tenant_id=p_tenant and f.tenant_id=p_tenant::text and f.is_active;
  if not found or (o.project_id is not null and not exists (
    select 1 from public.projects p where p.id=o.project_id and p.tenant_id=p_tenant and p.client_id=c.id
  )) then raise exception 'Link the registered customer contract and matching project' using errcode='23514'; end if;
  v_number := public.next_doc_number(p_tenant::text,'INV','INV');
  v_vat := round(o.claim_amount*p_vat/100,2);
  insert into public.finance_invoices
    (tenant_id,invoice_number,invoice_date,client_id,client_name,client_vat,client_cr,client_address,
     project_id,extract_ref,subtotal,vat_amount,total_amount,vat_rate,status,created_by,operations_claim_order_id)
  values(p_tenant::text,v_number,(now() at time zone 'Asia/Riyadh')::date,c.id,c.name,c.vat_number,c.cr_number,
    concat_ws('، ',c.street,c.district,c.city),o.project_id,o.internal_ref,o.claim_amount,v_vat,o.claim_amount+v_vat,p_vat,
    'مسودة',(select e.name from public.employees e where e.id=public.wathiq_current_employee_id(p_tenant)),o.id)
  returning id into v_invoice;
  insert into public.finance_invoice_items(invoice_id,description,quantity,unit,unit_price,total)
  values(v_invoice,'مستخلص عمليات وصيانة معتمد ' || o.internal_ref,1,'مستخلص',o.claim_amount,o.claim_amount);
  return v_number;
end;
$$;
revoke all on function public.wathiq_operations_invoice_draft(uuid,bigint,numeric) from public,anon;
grant execute on function public.wathiq_operations_invoice_draft(uuid,bigint,numeric) to authenticated;

create function public.wathiq_operations_contract_margins(p_tenant uuid,p_month date)
returns table(contract_id bigint,contract_name text,approved_revenue numeric,payroll numeric,fuel numeric,
  maintenance numeric,direct_cost numeric,margin numeric,unresolved_periods bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if public.wathiq_operations_finance_access(p_tenant) is distinct from true then raise insufficient_privilege; end if;
  return query
  with amounts as materialized (
    select o.contract_id as cid,coalesce(c.name,'بدون عقد مرتبط') as cname,
      public.wathiq_operations_team_margin(p_tenant,o.id) as costs
    from public.operations_orders o
    left join public.framework_contracts c on c.id=o.contract_id and c.tenant_id=p_tenant
    where o.tenant_id=p_tenant and o.team_id is not null and o.claim_status='approved'
      and o.period_start>=date_trunc('month',p_month)::date
      and o.period_start<(date_trunc('month',p_month)+interval '1 month')::date
  )
  select a.cid,a.cname,sum((a.costs->>'amount')::numeric),sum((a.costs->>'payroll')::numeric),
    sum((a.costs->>'fuel')::numeric),sum((a.costs->>'maintenance')::numeric),sum((a.costs->>'direct')::numeric),
    case when count(*) filter(where a.costs->>'margin' is null)=0 then sum((a.costs->>'margin')::numeric) end,
    count(*) filter(where a.costs->>'margin' is null)
  from amounts a group by a.cid,a.cname order by a.cname;
end;
$$;
revoke all on function public.wathiq_operations_contract_margins(uuid,date) from public,anon;
grant execute on function public.wathiq_operations_contract_margins(uuid,date) to authenticated;


create function public.wathiq_operations_work_alerts(p_tenant uuid)
returns jsonb language sql stable security invoker set search_path=''
as $$
  select jsonb_build_object(
    'late',(select count(*) from public.operations_orders o where o.tenant_id=p_tenant
      and o.scheduled_for<(now() at time zone 'Asia/Riyadh')::date and o.execution_status in ('assigned','planned','executing')),
    'to_review',(select count(*) from public.operations_scope_items i join public.operations_orders o on o.id=i.order_id
      where i.tenant_id=p_tenant and o.execution_status in ('completed','accepted','closed')
        and i.actual_quantity is not null and i.client_approved_quantity is null and o.claim_status in ('none','returned')),
    'pending',(select count(*) from public.operations_scope_items i join public.operations_orders o on o.id=i.order_id
      where i.tenant_id=p_tenant and o.execution_status<>'cancelled' and i.client_pending_quantity>0
        and not exists(select 1 from public.operations_scope_items x where x.carried_from=i.id))
  )
$$;
revoke all on function public.wathiq_operations_work_alerts(uuid) from public,anon;
grant execute on function public.wathiq_operations_work_alerts(uuid) to authenticated;

commit;
