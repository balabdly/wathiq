begin;

alter table public.framework_contracts
  add column client_id integer references public.finance_clients(id),
  add constraint framework_contract_customer_key unique (id, tenant_id, client_id),
  add constraint framework_contract_registration_dates check (
    client_id is null or (start_date is not null and end_date is not null and end_date >= start_date)
  );

-- Older catalog workflows still create and use records without a registered customer.
create policy framework_contract_registration_insert on public.framework_contracts
  as restrictive for insert to public with check (client_id is null);
create policy framework_contract_registration_update on public.framework_contracts
  as restrictive for update to public using (client_id is null) with check (client_id is null);
create policy framework_contract_registration_delete on public.framework_contracts
  as restrictive for delete to public using (client_id is null);

create function public.wathiq_register_customer_contract(
  p_tenant uuid, p_client integer, p_number text, p_name text, p_start date, p_end date
) returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  customer_name text;
  contract_id bigint;
  contract_number text := nullif(btrim(p_number), '');
begin
  if not exists (
    select 1 from public.employees e
    where e.id = public.wathiq_current_employee_id(p_tenant)
      and e.tenant_id = p_tenant and (e.role = 'مدير عام' or e.permissions ? 'finance')
  ) then
    raise exception 'Finance permission required' using errcode = '42501';
  end if;

  select c.name into customer_name from public.finance_clients c
  where c.id = p_client and c.tenant_id = p_tenant::text and c.is_active;
  if customer_name is null or contract_number is null or nullif(btrim(p_name), '') is null
    or p_start is null or p_end is null or p_end < p_start then
    raise exception 'Valid tenant customer, reference and contract dates required' using errcode = '23514';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('wathiq:contract:' || p_tenant::text || ':' || lower(contract_number), 0)
  );
  if exists (
    select 1 from public.framework_contracts c where c.tenant_id = p_tenant
      and lower(btrim(c.contract_no)) = lower(contract_number)
      and (c.contract_no <> contract_number or c.client_id is not null)
  ) then
    raise exception 'Contract number already registered' using errcode = '23505';
  end if;

  insert into public.framework_contracts as c
    (tenant_id, client_id, client_name, contract_no, name, start_date, end_date)
  values (p_tenant, p_client, customer_name, contract_number, btrim(p_name), p_start, p_end)
  on conflict (tenant_id, contract_no) do update
    set client_id = excluded.client_id, client_name = excluded.client_name,
        name = excluded.name, start_date = excluded.start_date, end_date = excluded.end_date
    where c.client_id is null
  returning id into contract_id;
  if contract_id is null then
    raise exception 'Contract number already registered' using errcode = '23505';
  end if;
  return contract_id;
end;
$$;

revoke all on function public.wathiq_register_customer_contract(uuid,integer,text,text,date,date)
  from public, anon, authenticated;
grant execute on function public.wathiq_register_customer_contract(uuid,integer,text,text,date,date)
  to authenticated;

alter table public.projects
  add column customer_contract_id bigint,
  add constraint projects_customer_contract_matches_customer
    foreign key (customer_contract_id, tenant_id, client_id)
    references public.framework_contracts (id, tenant_id, client_id),
  add constraint projects_customer_contract_requires_work_order check (
    customer_contract_id is null or (
      tenant_id is not null and client_id is not null and nullif(btrim(wo_number), '') is not null
    )
  );

create unique index projects_unique_contract_work_order
  on public.projects (customer_contract_id, lower(btrim(wo_number)))
  where customer_contract_id is not null;

commit;
