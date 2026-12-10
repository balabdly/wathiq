begin;

alter table public.operations_orders add column requires_scope_review boolean not null default false;
alter table public.operations_orders alter column requires_scope_review set default true;

create table public.operations_scope_items (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.operations_orders(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id),
  boq_item_id bigint references public.framework_boq_items(id),
  item_code text,
  description text not null check (length(btrim(description)) between 1 and 500),
  unit text,
  unit_price numeric,
  estimated_quantity numeric(14,3) not null check (estimated_quantity > 0 and estimated_quantity <> 'NaN'::numeric),
  actual_quantity numeric(14,3) check (actual_quantity >= 0 and actual_quantity <> 'NaN'::numeric),
  approved boolean not null default false,
  created_by bigint not null
);
create index operations_scope_order_idx on public.operations_scope_items(order_id);
alter table public.operations_scope_items enable row level security;
revoke all on public.operations_scope_items from public, anon, authenticated;
grant select on public.operations_scope_items to authenticated;
create policy operations_scope_read on public.operations_scope_items for select to authenticated
  using (public.wathiq_operations_access(tenant_id) is not null);

create function public.wathiq_operations_scope_change(p_tenant uuid, p_order bigint, p_action text, p_item bigint, p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_order public.operations_orders;
  v_boq public.framework_boq_items;
  v_actor bigint := public.wathiq_current_employee_id(p_tenant);
  v_boq_id bigint := nullif(p_data->>'boq', '')::bigint;
begin
  if v_actor is null or public.wathiq_operations_access(p_tenant) is null then
    raise exception 'Operations access required' using errcode = '42501';
  end if;
  if p_action = 'approve' then
    if public.wathiq_operations_finance_access(p_tenant) is distinct from true then
      raise exception 'Approval permission required' using errcode = '42501';
    end if;
  elsif public.wathiq_operations_access(p_tenant) is distinct from 'edit' then
    raise exception 'Operations edit required' using errcode = '42501';
  end if;

  select * into v_order from public.operations_orders where id = p_order and tenant_id = p_tenant for update;
  if not found or v_order.work_type = 'inspection' or v_order.execution_status = 'cancelled'
    or v_order.claim_status not in ('none', 'returned') then
    raise exception 'Scope cannot be changed for this order' using errcode = '22023';
  end if;

  if p_action = 'add' then
    if v_boq_id is not null then
      select * into v_boq from public.framework_boq_items where id = v_boq_id
        and tenant_id = p_tenant and contract_id = v_order.contract_id and is_active;
      if not found then raise exception 'Invalid contract item' using errcode = '22023'; end if;
    end if;
    insert into public.operations_scope_items(order_id, tenant_id, boq_item_id, item_code, description,
      unit, unit_price, estimated_quantity, approved, created_by)
    values (p_order, p_tenant, v_boq_id, v_boq.item_code,
      coalesce(nullif(btrim(p_data->>'description'), ''), v_boq.description_ar, v_boq.description_en, v_boq.item_code),
      v_boq.unit, v_boq.unit_price, (p_data->>'estimate')::numeric, v_boq_id is not null, v_actor)
    returning id into p_item;
  elsif p_action = 'actual' then
    update public.operations_scope_items set actual_quantity = (p_data->>'actual')::numeric
      where id = p_item and order_id = p_order and tenant_id = p_tenant;
    if not found then raise exception 'Invalid scope item' using errcode = '22023'; end if;
  elsif p_action = 'approve' then
    update public.operations_scope_items set approved = true
      where id = p_item and order_id = p_order and tenant_id = p_tenant and created_by <> v_actor;
    if not found then raise exception 'Invalid scope approval' using errcode = '22023'; end if;
  else
    raise exception 'Invalid scope action' using errcode = '22023';
  end if;
  insert into public.operations_history(tenant_id, order_id, employee_id, auth_user_id, action, detail)
    values (p_tenant, p_order, v_actor, auth.uid(), 'scope_' || p_action, p_data || jsonb_build_object('item', p_item));
end;
$$;
revoke all on function public.wathiq_operations_scope_change(uuid,bigint,text,bigint,jsonb) from public, anon;
grant execute on function public.wathiq_operations_scope_change(uuid,bigint,text,bigint,jsonb) to authenticated;

create function public.wathiq_operations_scope_claim_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.requires_scope_review and new.work_type <> 'inspection' and new.contract_id is not null
    and ((new.execution_status = 'executing' and old.execution_status <> 'executing' and new.work_type <> 'emergency')
      or (new.claim_status = 'submitted' and old.claim_status <> 'submitted'))
    and not exists (select 1 from public.operations_scope_items where order_id = new.id)
  then raise exception 'Record maintenance scope before proceeding' using errcode = '22023'; end if;
  if new.work_type = 'inspection' and old.work_type <> 'inspection'
    and exists (select 1 from public.operations_scope_items where order_id = new.id)
  then raise exception 'Maintenance order already has scope items' using errcode = '22023'; end if;
  if new.claim_status = 'submitted' and old.claim_status <> 'submitted'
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
revoke all on function public.wathiq_operations_scope_claim_guard() from public, anon, authenticated;
create trigger operations_scope_claim_guard before update on public.operations_orders
  for each row execute function public.wathiq_operations_scope_claim_guard();

commit;
