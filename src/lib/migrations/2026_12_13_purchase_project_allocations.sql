begin;

alter table public.finance_vendor_invoices
  add column has_project_allocations boolean not null default false;
alter table public.finance_vendor_invoice_items
  add column project_allocations jsonb not null default '[]' check (jsonb_typeof(project_allocations) = 'array');

create function public.wathiq_save_allocated_vendor_draft(p_tenant uuid, p_invoice integer, p_header jsonb, p_lines jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  h public.finance_vendor_invoices;
  v_invoice_id integer := p_invoice;
  line jsonb;
  split jsonb;
  qty numeric;
  price numeric;
  line_total numeric;
  subtotal numeric;
  allocated boolean := false;
  po public.finance_purchase_orders;
begin
  if not exists (select 1 from public.employees e where e.tenant_id = p_tenant
    and e.id = public.wathiq_current_employee_id(p_tenant)
    and (e.role = 'مدير عام' or e.permissions ? 'finance')) then
    raise exception 'Finance permission required' using errcode = '42501';
  end if;

  h := jsonb_populate_record(null::public.finance_vendor_invoices, p_header);
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0
    or h.vat_rate is null or h.vat_rate not in (0,15) then
    raise exception 'Invoice lines and VAT rate are required' using errcode = '23514';
  end if;
  if h.project_id is not null and not exists (select 1 from public.projects p where p.id=h.project_id and p.tenant_id=p_tenant) then
    raise exception 'Invoice project is outside this organization' using errcode = '23514';
  end if;
  if not exists (select 1 from public.finance_vendors v where v.id=h.vendor_id and v.tenant_id::text=p_tenant::text) then
    raise exception 'Invoice vendor is outside this organization' using errcode = '23514';
  end if;
  if h.warehouse_id is not null and not exists (select 1 from public.warehouses w where w.id=h.warehouse_id and w.tenant_id::text=p_tenant::text) then
    raise exception 'Invoice warehouse is outside this organization' using errcode = '23514';
  end if;
  if h.po_id is not null then
    select * into po from public.finance_purchase_orders o where o.id=h.po_id and o.tenant_id::text=p_tenant::text;
    if not found or po.vendor_id is distinct from h.vendor_id then
      raise exception 'Invoice purchase order or supplier does not match' using errcode = '23514';
    end if;
  end if;

  subtotal := 0;
  for line in select value from jsonb_array_elements(p_lines) loop
    qty := (line->>'quantity')::numeric;
    price := (line->>'unit_price')::numeric;
    if qty is null or qty <= 0 or qty <> round(qty,3) or qty::text in ('NaN','Infinity','-Infinity')
      or price is null or price < 0 or price <> round(price,2) or price::text in ('NaN','Infinity','-Infinity')
      or nullif(btrim(line->>'description'),'') is null then
      raise exception 'Invalid invoice line' using errcode = '23514';
    end if;
    subtotal := subtotal + round(qty * price,2);
    split := coalesce(line->'weights','[]'::jsonb);
    if jsonb_typeof(split) <> 'array' then raise exception 'Invalid project weights' using errcode = '23514'; end if;
    if jsonb_array_length(split) > 0 then
      allocated := true;
      if exists (
        select 1 from jsonb_to_recordset(split) as s(project_id bigint, weight numeric)
        left join public.projects p on p.id=s.project_id and p.tenant_id=p_tenant
        where p.id is null or s.weight is null or s.weight <= 0 or s.weight > 100000000
          or s.weight <> round(s.weight,6) or s.weight::text in ('NaN','Infinity','-Infinity')
      ) or (select count(distinct s.project_id) from jsonb_to_recordset(split) as s(project_id bigint)) <> jsonb_array_length(split)
      then raise exception 'Enter one positive weight for each selected project' using errcode = '23514'; end if;
    end if;
  end loop;

  h.subtotal := subtotal;
  h.vat_amount := round(subtotal*h.vat_rate/100,2);
  h.total_amount := h.subtotal+h.vat_amount;
  if v_invoice_id is null then
    insert into public.finance_vendor_invoices
      (tenant_id,invoice_number,invoice_date,due_date,vendor_id,vendor_name,vendor_vat,po_id,project_id,delivery_to,
       warehouse_id,asset_type,subtotal,vat_amount,total_amount,vat_rate,status,notes,created_by,fleet_work_order_id,has_project_allocations)
    values (p_tenant::text,h.invoice_number,h.invoice_date,h.due_date,h.vendor_id,h.vendor_name,h.vendor_vat,h.po_id,h.project_id,h.delivery_to,
       h.warehouse_id,h.asset_type,h.subtotal,h.vat_amount,h.total_amount,h.vat_rate,'مسودة',h.notes,h.created_by,po.fleet_work_order_id,allocated)
    returning id into v_invoice_id;
  else
    update public.finance_vendor_invoices v
      set invoice_number=h.invoice_number,invoice_date=h.invoice_date,due_date=h.due_date,vendor_id=h.vendor_id,
          vendor_name=h.vendor_name,vendor_vat=h.vendor_vat,po_id=h.po_id,project_id=h.project_id,delivery_to=h.delivery_to,
          warehouse_id=h.warehouse_id,asset_type=h.asset_type,subtotal=h.subtotal,vat_amount=h.vat_amount,total_amount=h.total_amount,
          vat_rate=h.vat_rate,notes=h.notes,fleet_work_order_id=po.fleet_work_order_id,has_project_allocations=allocated
      where v.id=v_invoice_id and v.tenant_id=p_tenant::text and v.status='مسودة';
    if not found then raise exception 'Only a draft invoice can be updated' using errcode = '23514'; end if;
    delete from public.finance_vendor_invoice_items i where i.invoice_id=v_invoice_id;
  end if;

  for line in select value from jsonb_array_elements(p_lines) loop
    qty := (line->>'quantity')::numeric;
    price := (line->>'unit_price')::numeric;
    line_total := round(qty*price,2);
    select coalesce(jsonb_agg(jsonb_build_object('project_id',s.project_id,'weight',s.weight,
      'quantity',round(qty*s.running/s.denominator,3)-round(qty*(s.running-s.weight)/s.denominator,3),
      'amount',round(line_total*s.running/s.denominator,2)-round(line_total*(s.running-s.weight)/s.denominator,2))
      order by s.project_id),'[]'::jsonb)
    into split
    from (
      select project_id, weight, sum(weight) over(order by project_id) as running, sum(weight) over() as denominator
      from jsonb_to_recordset(coalesce(line->'weights','[]'::jsonb)) as t(project_id bigint, weight numeric)
    ) s;
    insert into public.finance_vendor_invoice_items (invoice_id,description,quantity,unit,unit_price,total,project_allocations)
    values (v_invoice_id,btrim(line->>'description'),qty,line->>'unit',price,line_total,split);
  end loop;
  return v_invoice_id;
end;
$$;

revoke all on function public.wathiq_save_allocated_vendor_draft(uuid,integer,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.wathiq_save_allocated_vendor_draft(uuid,integer,jsonb,jsonb) to authenticated;

create function public.wathiq_guard_vendor_allocations()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op='DELETE' then
    if old.has_project_allocations and old.status is distinct from 'مسودة' then
      raise exception 'Only allocated drafts can be deleted' using errcode = '23514';
    end if;
    return old;
  end if;
  if current_user not in ('authenticated','anon') then return new; end if;
  if tg_op='UPDATE' then
    if old.has_project_allocations and
      (to_jsonb(new) - 'status') is distinct from (to_jsonb(old) - 'status') then
      raise exception 'Use the allocation draft workflow' using errcode = '23514';
    end if;
    if old.has_project_allocations and new.status is distinct from old.status then
      if new.status='مسودة' or (old.status='مسودة' and (
        new.status is distinct from 'معتمدة' or not exists (
          select 1 from public.finance_journal_entries j where j.tenant_id::text=old.tenant_id::text
            and j.reference_id=old.id and j.reference_type='فاتورة مورد' and j.status='معتمد'
        )
      )) then raise exception 'Use the vendor invoice approval workflow' using errcode = '23514'; end if;
    end if;
    if new.has_project_allocations = old.has_project_allocations then return new; end if;
  end if;
  if new.has_project_allocations then raise exception 'Use the allocation draft workflow' using errcode = '23514'; end if;
  return new;
end;
$$;
create trigger vendor_invoice_allocation_guard before insert or update or delete on public.finance_vendor_invoices
  for each row execute function public.wathiq_guard_vendor_allocations();

create function public.wathiq_guard_vendor_allocation_lines()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_user in ('authenticated','anon') then
    if tg_op <> 'INSERT' and exists (select 1 from public.finance_vendor_invoices v where v.id=old.invoice_id and v.has_project_allocations) then
      raise exception 'Use the allocation draft workflow' using errcode = '23514';
    end if;
    if tg_op <> 'DELETE' and (new.project_allocations <> '[]' or exists (
      select 1 from public.finance_vendor_invoices v where v.id=new.invoice_id and v.has_project_allocations
    )) then raise exception 'Use the allocation draft workflow' using errcode = '23514'; end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger vendor_invoice_allocation_lines_guard before insert or update or delete on public.finance_vendor_invoice_items
  for each row execute function public.wathiq_guard_vendor_allocation_lines();

create function public.wathiq_project_vendor_costs(p_tenant text)
returns table(project_id bigint, amount numeric)
language sql stable security invoker set search_path = ''
as $$
  select costs.project_id, sum(costs.amount)
  from (
    select v.project_id::bigint as project_id, v.total_amount as amount
    from public.finance_vendor_invoices v
    where v.tenant_id=p_tenant and not v.has_project_allocations and v.project_id is not null
      and coalesce(v.status,'') not in ('ملغي','ملغى','ملغاة')
    union all
    select s.project_id,s.amount
    from public.finance_vendor_invoices v
    join public.finance_vendor_invoice_items i on i.invoice_id=v.id
    cross join lateral (
      select a.project_id,a.amount from jsonb_to_recordset(i.project_allocations) a(project_id bigint,amount numeric)
      union all
      select v.project_id::bigint,i.total where jsonb_array_length(i.project_allocations)=0 and v.project_id is not null
    ) s
    where v.tenant_id=p_tenant and v.has_project_allocations and v.status in ('معتمدة','مدفوعة','مدفوعة جزئياً')
  ) costs
  group by costs.project_id
$$;
revoke all on function public.wathiq_project_vendor_costs(text) from public, anon, authenticated;
grant execute on function public.wathiq_project_vendor_costs(text) to authenticated;

commit;
