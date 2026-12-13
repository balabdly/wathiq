begin;

alter table public.project_extracts
  add column billing_published_by bigint,
  add column billing_client_id integer references public.finance_clients(id);
create unique index project_extract_billing_kind
  on public.project_extracts (tenant_id, project_id, extract_type)
  where billing_published_by is not null;
create unique index project_extract_billing_reference
  on public.project_extracts (tenant_id, project_id, lower(btrim(extract_ref)))
  where billing_published_by is not null;

alter table public.finance_invoices
  add column project_extract_id bigint references public.project_extracts(id);
create unique index sales_one_invoice_per_project_extract
  on public.finance_invoices (project_extract_id) where project_extract_id is not null;

create function public.wathiq_publish_project_extract(p_tenant uuid, p_project bigint, p_kind text)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  actor public.employees;
  p public.projects;
  c public.project_closure;
  ref text;
  v_amount numeric;
  kind text;
  extract_id bigint;
begin
  select * into actor from public.employees e where e.tenant_id = p_tenant
    and e.id = public.wathiq_current_employee_id(p_tenant);
  if actor.id is null or not (coalesce(actor.role = 'مدير عام',false)
    or coalesce(to_jsonb(actor.permissions) ? 'projects_edit',false)) then
    raise exception 'Project edit permission required' using errcode='42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wathiq:claims:' || p_tenant::text,0));
  select * into p from public.projects where id=p_project and tenant_id=p_tenant;
  select * into c from public.project_closure where project_id=p_project and tenant_id=p_tenant for share;
  if p.id is null or c.id is null or not exists (
    select 1 from public.finance_clients x where x.id=p.client_id and x.tenant_id=p_tenant::text and x.is_active
  ) then raise exception 'An active project customer is required' using errcode='23514'; end if;

  if p_kind='partial' and c.partial_invoice_skipped is not true and c.partial_invoice_date is not null then
    ref := nullif(btrim(c.partial_invoice_number),'');
    v_amount := c.partial_invoice_amount;
    kind := 'INTERIM_50';
  elsif p_kind='final' and c.final_invoice_date is not null then
    ref := nullif(btrim(c.final_invoice_number),'');
    v_amount := c.final_invoice_amount;
    kind := case when c.partial_invoice_skipped then 'FULL_100' else 'FINAL_50' end;
  end if;
  if ref is null or v_amount is null or v_amount <= 0 or v_amount <> round(v_amount,2)
      or v_amount::text in ('NaN','Infinity','-Infinity') or ref ~* '^OM-[0-9]+$' then
    raise exception 'A saved extract date, reference and positive pre-VAT amount are required' using errcode='23514';
  end if;

  select x.id into extract_id from public.project_extracts x
    where x.tenant_id=p_tenant and x.project_id=p_project and x.billing_published_by is not null
      and x.extract_type=kind and lower(btrim(x.extract_ref))=lower(ref)
      and x.billing_client_id=p.client_id and x.amount=v_amount;
  if extract_id is not null then return extract_id; end if;
  if exists (select 1 from public.project_extracts x where x.tenant_id=p_tenant and x.project_id=p_project
      and x.billing_published_by is not null and (x.extract_type=kind
        or (kind in ('FINAL_50','FULL_100') and x.extract_type in ('FINAL_50','FULL_100'))))
    or exists (select 1 from public.finance_invoices i where i.tenant_id=p_tenant::text and i.project_id=p_project
      and lower(btrim(i.extract_ref))=lower(ref)) then
    raise exception 'Extract already published or invoice reference already exists' using errcode='23505';
  end if;

  insert into public.project_extracts (tenant_id, project_id, extract_type, percentage, amount, extract_ref,
    status, created_by, billing_published_by, billing_client_id)
  values (p_tenant,p_project,kind,case when kind='FULL_100' then 100 else 50 end,v_amount,ref,
    'approved',actor.name,actor.id,p.client_id)
  returning id into extract_id;
  return extract_id;
end;
$$;

create function public.wathiq_sales_project_extracts(p_tenant uuid)
returns table(extract_id bigint, project_id bigint, project_name text, customer_name text, extract_ref text,
  extract_amount numeric, invoice_id integer, invoice_number text, invoice_status text)
language sql stable security definer set search_path = ''
as $$
  select e.id,e.project_id,p.name,c.name,e.extract_ref,e.amount,i.id,i.invoice_number,i.status
  from public.project_extracts e
  join public.projects p on p.id=e.project_id and p.tenant_id=e.tenant_id
  join public.finance_clients c on c.id=e.billing_client_id and c.tenant_id=e.tenant_id::text
  left join public.finance_invoices i on i.project_extract_id=e.id and i.tenant_id=e.tenant_id::text
  where e.tenant_id=p_tenant and e.billing_published_by is not null and e.status='approved'
    and exists (select 1 from public.employees a where a.tenant_id=p_tenant
      and a.id=public.wathiq_current_employee_id(p_tenant) and (a.role='مدير عام' or to_jsonb(a.permissions) ? 'finance'))
  order by e.id desc
$$;

create function public.wathiq_draft_invoice_from_extract(p_tenant uuid, p_extract bigint, p_vat numeric)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  actor public.employees;
  e public.project_extracts;
  c public.finance_clients;
  inv integer;
  vat numeric;
  num text;
begin
  select * into actor from public.employees a where a.tenant_id=p_tenant and a.id=public.wathiq_current_employee_id(p_tenant);
  if actor.id is null or not (coalesce(actor.role='مدير عام',false) or coalesce(to_jsonb(actor.permissions) ? 'finance',false))
    then raise exception 'Finance permission required' using errcode='42501'; end if;
  if p_vat is null or p_vat not in (0,15) then raise exception 'Confirm the applicable VAT rate'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wathiq:claims:' || p_tenant::text,0));
  select * into e from public.project_extracts where id=p_extract and tenant_id=p_tenant
    and billing_published_by is not null and status='approved' for update;
  if not found then raise exception 'Approved extract unavailable' using errcode='23514'; end if;
  select id into inv from public.finance_invoices where project_extract_id=e.id and tenant_id=p_tenant::text;
  if inv is not null then return inv; end if;
  if exists (select 1 from public.finance_invoices i where i.tenant_id=p_tenant::text
      and i.project_id=e.project_id and lower(btrim(i.extract_ref))=lower(btrim(e.extract_ref))) then
    raise exception 'An invoice already references this project extract' using errcode='23505';
  end if;
  select * into c from public.finance_clients where id=e.billing_client_id and tenant_id=p_tenant::text and is_active;
  if not found then raise exception 'The extract customer is inactive' using errcode='23514'; end if;
  vat := round(e.amount*p_vat/100,2);
  num := public.next_doc_number(p_tenant::text,'INV','INV');
  insert into public.finance_invoices (tenant_id,invoice_number,invoice_date,client_id,client_name,client_vat,client_cr,
    client_address,project_id,extract_ref,subtotal,vat_amount,total_amount,vat_rate,status,created_by,project_extract_id)
  values (p_tenant::text,num,(now() at time zone 'Asia/Riyadh')::date,c.id,c.name,c.vat_number,c.cr_number,
    concat_ws('، ',c.street,c.district,c.city),e.project_id,e.extract_ref,e.amount,vat,e.amount+vat,p_vat,'مسودة',actor.name,e.id)
  returning id into inv;
  insert into public.finance_invoice_items (invoice_id,description,quantity,unit,unit_price,total)
  values (inv,'مستخلص أعمال معتمد ' || e.extract_ref,1,'مستخلص',e.amount,e.amount);
  return inv;
end;
$$;

create function public.wathiq_guard_published_extract()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_user in ('authenticated','anon') then
    if tg_op <> 'INSERT' and old.billing_published_by is not null then
      raise exception 'Published extracts are locked' using errcode='23514';
    end if;
    if tg_op <> 'DELETE' and new.billing_published_by is not null then
      raise exception 'Publish project extracts through the approved workflow' using errcode='42501';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger sales_guard_published_extract before insert or update or delete on public.project_extracts
for each row execute function public.wathiq_guard_published_extract();

create function public.wathiq_guard_extract_invoice()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_user not in ('authenticated','anon') then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if tg_op='UPDATE' and old.project_extract_id is not null then
    if (new.project_extract_id,new.tenant_id,new.project_id,new.client_id,new.extract_ref,new.invoice_number,new.subtotal,
        new.vat_rate,new.vat_amount,new.total_amount) is distinct from
       (old.project_extract_id,old.tenant_id,old.project_id,old.client_id,old.extract_ref,old.invoice_number,old.subtotal,
        old.vat_rate,old.vat_amount,old.total_amount) then
      raise exception 'The approved extract and invoice amounts are locked' using errcode='23514';
    end if;
    return new;
  end if;
  if tg_op='DELETE' then
    if old.project_extract_id is not null and old.status is distinct from 'مسودة' then
      raise exception 'Only a linked draft can be deleted' using errcode='23514';
    end if;
    return old;
  end if;
  if new.project_extract_id is not null then
    raise exception 'Use the project extract invoicing workflow' using errcode='42501';
  end if;
  if new.project_id is not null and nullif(btrim(new.extract_ref),'') is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wathiq:claims:' || new.tenant_id::text,0));
    if exists(select 1 from public.project_extracts e where e.tenant_id::text=new.tenant_id::text
      and e.project_id=new.project_id and e.billing_published_by is not null and lower(btrim(e.extract_ref))=lower(btrim(new.extract_ref))) then
      raise exception 'Create this invoice from the published project extract' using errcode='23505';
    end if;
  end if;
  return new;
end;
$$;
create trigger sales_guard_extract_invoice before insert or update or delete on public.finance_invoices
for each row execute function public.wathiq_guard_extract_invoice();

create function public.wathiq_guard_extract_invoice_items()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if current_user in ('authenticated','anon') then
    if tg_op <> 'INSERT' and exists(select 1 from public.finance_invoices f where f.id=old.invoice_id and f.project_extract_id is not null) then
      raise exception 'Approved extract invoice lines are locked' using errcode='23514';
    end if;
    if tg_op <> 'DELETE' and exists(select 1 from public.finance_invoices f where f.id=new.invoice_id and f.project_extract_id is not null) then
      raise exception 'Approved extract invoice lines are locked' using errcode='23514';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger sales_guard_extract_invoice_items before insert or update or delete on public.finance_invoice_items
for each row execute function public.wathiq_guard_extract_invoice_items();

revoke all on function public.wathiq_publish_project_extract(uuid,bigint,text),
  public.wathiq_sales_project_extracts(uuid), public.wathiq_draft_invoice_from_extract(uuid,bigint,numeric),
  public.wathiq_guard_published_extract(), public.wathiq_guard_extract_invoice(), public.wathiq_guard_extract_invoice_items()
  from public, anon, authenticated;
grant execute on function public.wathiq_publish_project_extract(uuid,bigint,text),
  public.wathiq_sales_project_extracts(uuid), public.wathiq_draft_invoice_from_extract(uuid,bigint,numeric)
  to authenticated;

commit;
