begin;

create table public.operations_classifications (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id),
  kind text not null check (kind in ('department', 'work_type')),
  label text not null check (length(btrim(label)) between 1 and 100),
  region text not null default '' check (length(region) <= 100),
  work_type text,
  check ((kind = 'department' and work_type is null) or
         (kind = 'work_type' and work_type is not null and work_type in ('inspection', 'corrective')))
);
create unique index operations_classification_name_idx on public.operations_classifications
  (tenant_id, kind, lower(region), lower(label));
alter table public.operations_classifications enable row level security;
revoke all on public.operations_classifications from public, anon, authenticated;
grant select on public.operations_classifications to authenticated;
create policy operations_classification_read on public.operations_classifications for select to authenticated
  using (public.wathiq_operations_access(tenant_id) is not null);

alter table public.operations_orders
  add column department_id bigint references public.operations_classifications(id),
  add column classification_id bigint references public.operations_classifications(id),
  add column purchase_order_number text check (length(purchase_order_number) between 1 and 200);

alter table public.operations_orders drop constraint operations_orders_execution_status_check;
alter table public.operations_orders add constraint operations_orders_execution_status_check
  check (execution_status in ('assigned','planned','executing','completed','accepted','closed','cancelled'));

create function public.wathiq_operations_classification_admin(p_tenant uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.employees
    where tenant_id = p_tenant and id = public.wathiq_current_employee_id(p_tenant)
      and (is_tenant_owner or role = 'مدير عام')
  )
$$;

create function public.wathiq_operations_add_classification(
  p_tenant uuid, p_kind text, p_label text, p_region text, p_work_type text
)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
begin
  if public.wathiq_operations_access(p_tenant) is distinct from 'edit'
    or (p_kind = 'work_type' and not public.wathiq_operations_classification_admin(p_tenant))
  then raise exception 'Classification permission required' using errcode = '42501'; end if;

  insert into public.operations_classifications(tenant_id, kind, label, region, work_type)
  values (p_tenant, p_kind, btrim(p_label), btrim(coalesce(p_region, '')), p_work_type)
  returning id into v_id;
  return v_id;
end;
$$;

alter function public.wathiq_operations_change(uuid,text,bigint,jsonb)
  rename to wathiq_operations_change_base;
revoke all on function public.wathiq_operations_change_base(uuid,text,bigint,jsonb)
  from public, anon, authenticated;

create function public.wathiq_operations_change(p_tenant uuid, p_action text, p_id bigint, p_data jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_department bigint;
  v_classification bigint;
  v_work_type text;
  v_order public.operations_orders;
  v_actor bigint;
  v_purchase_order text := nullif(btrim(p_data->>'purchase_order'), '');
begin
  if p_action not in ('create', 'edit_order', 'purchase_order', 'close_inspection', 'delete_order', 'cancel_order') then
    return public.wathiq_operations_change_base(p_tenant, p_action, p_id, p_data);
  end if;

  v_actor := public.wathiq_current_employee_id(p_tenant);
  if v_actor is null or (public.wathiq_operations_access(p_tenant) is distinct from 'edit'
    and not (p_action = 'purchase_order' and public.wathiq_operations_finance_access(p_tenant) is true))
  then raise exception 'Operations permission required' using errcode = '42501'; end if;

  if p_action in ('create', 'edit_order') then
    v_department := nullif(p_data->>'department','')::bigint;
    v_classification := nullif(p_data->>'classification','')::bigint;
    if v_department is not null and not exists (
      select 1 from public.operations_classifications
      where id = v_department and tenant_id = p_tenant and kind = 'department'
    ) then raise exception 'Invalid department' using errcode = '22023'; end if;
    if v_classification is not null then
      select work_type into v_work_type from public.operations_classifications
      where id = v_classification and tenant_id = p_tenant and kind = 'work_type';
      if not found then raise exception 'Invalid work type' using errcode = '22023'; end if;
      p_data := p_data || jsonb_build_object('work_type', v_work_type);
    end if;
  end if;

  if p_action = 'create' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      'operations:create:' || p_tenant::text || ':' || coalesce(p_data->>'request',''), 0));
    select id into v_id from public.operations_orders
      where tenant_id = p_tenant and request_id = (p_data->>'request')::uuid;
    if found then return v_id; end if;
    v_id := public.wathiq_operations_change_base(p_tenant, p_action, p_id, p_data);
    update public.operations_orders set department_id = v_department, classification_id = v_classification,
      purchase_order_number = v_purchase_order where id = v_id and tenant_id = p_tenant;
    return v_id;
  end if;

  select * into v_order from public.operations_orders where id = p_id and tenant_id = p_tenant for update;
  if not found then raise exception 'Order unavailable' using errcode = '42501'; end if;
  if p_action in ('delete_order', 'cancel_order') then
    if v_order.claim_status <> 'none' or v_order.billing_status <> 'unbilled'
      or exists (select 1 from public.operations_costs where order_id = p_id)
      or v_order.execution_status = 'cancelled'
    then raise exception 'Order has linked activity' using errcode = '22023'; end if;
    if p_action = 'delete_order' then
      if v_order.execution_status <> 'assigned' or v_order.official_number is not null
        or v_order.purchase_order_number is not null then
        raise exception 'Only unassigned drafts can be deleted' using errcode = '22023';
      end if;
      update public.operations_history set order_id = null where order_id = p_id;
      delete from public.operations_orders where id = p_id;
    else
      if length(coalesce(btrim(p_data->>'text'),'')) not between 1 and 1000 then
        raise exception 'Cancellation reason required' using errcode = '22023';
      end if;
      update public.operations_orders set execution_status = 'cancelled', closure_notes = btrim(p_data->>'text')
        where id = p_id;
    end if;
  elsif p_action = 'purchase_order' then
    if v_order.billing_status <> 'unbilled' then raise exception 'Order already invoiced' using errcode = '22023'; end if;
    update public.operations_orders set purchase_order_number = v_purchase_order where id = p_id;
  elsif p_action = 'close_inspection' then
    if v_order.work_type <> 'inspection' or v_order.execution_status not in ('assigned', 'planned', 'executing', 'completed', 'accepted')
      then raise exception 'Invalid inspection closure' using errcode = '22023'; end if;
    update public.operations_orders set execution_status = 'closed' where id = p_id;
  else
    if v_order.execution_status not in ('assigned', 'planned') or v_order.claim_status <> 'none'
      then raise exception 'Invalid edit state' using errcode = '22023'; end if;
    update public.operations_orders
      set title = btrim(p_data->>'title'), client_asset = btrim(p_data->>'asset'),
          work_type = coalesce(p_data->>'work_type', v_order.work_type),
          department_id = v_department, classification_id = v_classification
      where id = p_id;
  end if;
  insert into public.operations_history(tenant_id, order_id, employee_id, auth_user_id, action, detail)
    values (p_tenant, case when p_action = 'delete_order' then null else p_id end, v_actor, auth.uid(), p_action, to_jsonb(v_order));
  return p_id;
end;
$$;

revoke all on function public.wathiq_operations_change(uuid,text,bigint,jsonb),
  public.wathiq_operations_classification_admin(uuid),
  public.wathiq_operations_add_classification(uuid,text,text,text,text) from public, anon;
grant execute on function public.wathiq_operations_change(uuid,text,bigint,jsonb),
  public.wathiq_operations_classification_admin(uuid),
  public.wathiq_operations_add_classification(uuid,text,text,text,text) to authenticated;

commit;
