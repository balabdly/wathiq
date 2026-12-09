-- Apply after the security/HR-finance migrations and sec_workflow_schema.sql.
begin;

create table public.operations_workflows (
  tenant_id uuid primary key references public.tenants(id),
  planning_label text not null check (length(btrim(planning_label)) between 1 and 80),
  execution_label text not null check (length(btrim(execution_label)) between 1 and 80),
  acceptance_label text not null check (length(btrim(acceptance_label)) between 1 and 80),
  allow_direct_execution boolean not null default false
);

create table public.operations_orders (
  id bigint generated always as identity primary key,
  internal_ref text generated always as ('OM-' || id::text) stored unique,
  tenant_id uuid not null references public.tenants(id),
  request_id uuid not null,
  created_by bigint not null,
  created_at timestamptz not null default now(),
  title text not null check (length(btrim(title)) between 1 and 200),
  client_asset text not null check (length(btrim(client_asset)) between 1 and 200),
  work_type text not null default 'corrective' check (work_type in ('inspection','preventive','predictive','corrective','emergency')),
  assignment_source text not null check (assignment_source in ('verbal','written')),
  assignment_reference text not null check (length(btrim(assignment_reference)) between 1 and 500),
  official_number text check (length(official_number) between 1 and 200),
  project_id bigint references public.projects(id),
  contract_id bigint references public.framework_contracts(id),
  cost_type text not null check (cost_type in ('CAPEX','OPEX')),
  budget_status text not null default 'pending' check (budget_status in ('pending','available','unavailable')),
  execution_status text not null default 'assigned' check (execution_status in ('assigned','planned','executing','completed','accepted','closed')),
  scheduled_for date,
  planning_notes text,
  execution_notes text,
  acceptance_reference text,
  closure_notes text,
  claim_amount numeric(18,2) check (claim_amount > 0 and claim_amount < 10000000000000000),
  claim_submitted_by bigint,
  claim_approved_by bigint,
  claim_status text not null default 'none' check (claim_status in ('none','submitted','approved','returned')),
  financial_note text,
  billing_status text not null default 'unbilled' check (billing_status in ('unbilled','invoiced')),
  invoice_reference text,
  invoice_id bigint unique references public.finance_invoices(id),
  invoiced_amount numeric(18,2),
  collection_status text not null default 'uncollected' check (collection_status in ('uncollected','partial','collected')),
  collected_amount numeric(18,2) not null default 0 check (collected_amount >= 0),
  unique (tenant_id, request_id)
);
create index operations_orders_tenant_id_idx on public.operations_orders(tenant_id,id desc);
create unique index operations_official_number_idx on public.operations_orders(tenant_id,lower(btrim(official_number))) where official_number is not null;
create unique index operations_invoice_reference_idx on public.operations_orders(tenant_id,lower(btrim(invoice_reference))) where invoice_reference is not null;

create table public.operations_history (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id),
  order_id bigint references public.operations_orders(id),
  employee_id bigint not null,
  auth_user_id uuid not null,
  action text not null,
  detail jsonb not null,
  happened_at timestamptz not null default now()
);

create table public.operations_costs (
  expense_id bigint primary key references public.finance_expenses(id),
  order_id bigint not null references public.operations_orders(id),
  tenant_id uuid not null references public.tenants(id),
  expense_reference text not null,
  amount numeric(18,2) not null check (amount > 0 and amount < 10000000000000000),
  linked_by bigint not null,
  linked_at timestamptz not null default now()
);
create index operations_costs_order_idx on public.operations_costs(order_id);

alter table public.operations_orders enable row level security;
alter table public.operations_workflows enable row level security;
alter table public.operations_history enable row level security;
alter table public.operations_costs enable row level security;
revoke all on public.operations_orders, public.operations_workflows, public.operations_history, public.operations_costs from public, anon, authenticated;
grant select on public.operations_orders, public.operations_workflows, public.operations_costs to authenticated;

create function public.wathiq_operations_access(p_tenant uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when e.role='مدير عام' or e.is_tenant_owner or e.permissions ? 'operations_edit' then 'edit'
    when e.permissions ?| array['operations_view','finance'] then 'view'
  end
  from public.employees e
  where e.tenant_id=p_tenant and e.id=public.wathiq_current_employee_id(p_tenant)
$$;
revoke all on function public.wathiq_operations_access(uuid) from public, anon;
grant execute on function public.wathiq_operations_access(uuid) to authenticated;

create function public.wathiq_operations_finance_access(p_tenant uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.wathiq_operations_access(p_tenant) is not null
    and public.wathiq_is_finance_approver(p_tenant,'operations_claim',0)
$$;
revoke all on function public.wathiq_operations_finance_access(uuid) from public, anon;
grant execute on function public.wathiq_operations_finance_access(uuid) to authenticated;

-- An invoice for operations carries the fixed internal reference in the
-- existing finance invoice extract_ref field.
create unique index operations_finance_invoice_claim_idx on public.finance_invoices
  (tenant_id, upper(btrim(extract_ref))) where upper(btrim(extract_ref)) ~ '^OM-[0-9]+$';

create function public.wathiq_operations_guard_finance_invoice()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='UPDATE' and (
    new.tenant_id is distinct from old.tenant_id or new.extract_ref is distinct from old.extract_ref
    or new.subtotal is distinct from old.subtotal or new.total_amount is distinct from old.total_amount
    or new.project_id is distinct from old.project_id or new.invoice_number is distinct from old.invoice_number
    or new.status not in ('مرسلة','مدفوعة','مدفوعة جزئياً')
  ) and exists (select 1 from public.operations_orders where invoice_id=old.id) then
    raise exception 'Operations invoice identity and totals are locked' using errcode='23514';
  end if;
  if upper(btrim(new.extract_ref)) ~ '^OM-[0-9]+$' and not exists (
    select 1 from public.operations_orders o
    where o.tenant_id::text=new.tenant_id::text
      and o.internal_ref=upper(btrim(new.extract_ref)) and o.claim_status='approved'
      and o.claim_amount=new.subtotal
      and (o.project_id is null or o.project_id=new.project_id)
  ) then
    raise exception 'Matching approved operations claim required' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.wathiq_operations_guard_finance_invoice() from public, anon, authenticated;
create trigger operations_guard_finance_invoice
before insert or update of tenant_id,extract_ref,subtotal,total_amount,project_id,invoice_number,status on public.finance_invoices
for each row execute function public.wathiq_operations_guard_finance_invoice();

create policy operations_read on public.operations_orders for select to authenticated
  using (public.wathiq_operations_access(tenant_id) is not null);
create policy operations_workflow_read on public.operations_workflows for select to authenticated
  using (public.wathiq_operations_access(tenant_id) is not null);
create policy operations_costs_read on public.operations_costs for select to authenticated
  using (public.wathiq_operations_access(tenant_id) is not null);

-- Serialize ownership of a claim across operations and the existing project
-- extracts. Linked projects share one billing owner while a claim is active.
create function public.wathiq_operations_guard_project_extract()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'cancelled' then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wathiq:claims:' || new.tenant_id::text,0));
  if exists (
    select 1 from public.operations_orders o
    join public.projects p on p.id=new.project_id and p.tenant_id::text=new.tenant_id::text
    where o.tenant_id::text=new.tenant_id::text and o.claim_status in ('submitted','approved')
      and (o.project_id=p.id or lower(btrim(o.official_number))=lower(btrim(p.wo_number)))
  ) then
    raise exception 'Active operations claim owns this work' using errcode='23505';
  end if;
  return new;
end;
$$;
revoke all on function public.wathiq_operations_guard_project_extract() from public, anon, authenticated;
create trigger operations_guard_project_extract
before insert or update of project_id,tenant_id,status on public.project_extracts
for each row execute function public.wathiq_operations_guard_project_extract();

create function public.wathiq_operations_guard_project_order_number()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.wo_number is not distinct from old.wo_number or new.wo_number is null then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wathiq:claims:' || new.tenant_id::text,0));
  if exists (
    select 1 from public.project_extracts x
    where x.project_id=new.id and x.tenant_id::text=new.tenant_id::text and x.status <> 'cancelled'
  ) and exists (
    select 1 from public.operations_orders o
    where o.tenant_id::text=new.tenant_id::text and o.claim_status in ('submitted','approved')
      and lower(btrim(o.official_number))=lower(btrim(new.wo_number))
  ) then
    raise exception 'Active operations claim owns this work' using errcode='23505';
  end if;
  return new;
end;
$$;
revoke all on function public.wathiq_operations_guard_project_order_number() from public, anon, authenticated;
create trigger operations_guard_project_order_number
before update of wo_number on public.projects
for each row execute function public.wathiq_operations_guard_project_order_number();

create function public.wathiq_operations_change(p_tenant uuid, p_action text, p_id bigint, p_data jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_actor bigint := public.wathiq_current_employee_id(p_tenant);
  v_access text := public.wathiq_operations_access(p_tenant);
  v_order public.operations_orders;
  v_detail jsonb;
  v_id bigint := p_id;
  v_text text := nullif(btrim(p_data->>'text'),'');
  v_amount numeric(18,2);
  v_project bigint;
  v_contract bigint;
  v_official text;
  v_request uuid;
  v_invoice public.finance_invoices;
  v_expense public.finance_expenses;
begin
  if p_action is null or v_actor is null or v_access is null then
    raise exception 'Operations permission required' using errcode='42501';
  end if;

  if p_action not in ('budget','approve','return','invoice','collect','cost') then
    if v_access <> 'edit' then raise exception 'Operations edit permission required' using errcode='42501'; end if;
  end if;

  if p_action = 'configure' then
    insert into public.operations_workflows values (
      p_tenant, btrim(p_data->>'planning'), btrim(p_data->>'execution'),
      btrim(p_data->>'acceptance'), coalesce((p_data->>'direct')::boolean,false)
    ) on conflict (tenant_id) do update set
      planning_label=excluded.planning_label, execution_label=excluded.execution_label,
      acceptance_label=excluded.acceptance_label, allow_direct_execution=excluded.allow_direct_execution;
    select to_jsonb(w) into v_detail from public.operations_workflows w where w.tenant_id=p_tenant;
    v_id := null;
  elsif p_action = 'create' then
    v_request := (p_data->>'request')::uuid;
    select id into v_id from public.operations_orders
      where tenant_id=p_tenant and request_id=v_request;
    if found then return v_id; end if;
    v_project := nullif(p_data->>'project','')::bigint;
    v_contract := nullif(p_data->>'contract','')::bigint;
    v_official := nullif(btrim(p_data->>'official'),'');
    if v_project is not null and not exists (
      select 1 from public.projects where id=v_project and tenant_id=p_tenant
    ) then raise exception 'Invalid project'; end if;
    if v_contract is not null and not exists (
      select 1 from public.framework_contracts where id=v_contract and tenant_id=p_tenant
    ) then raise exception 'Invalid contract'; end if;
    insert into public.operations_orders (tenant_id,request_id,created_by,title,client_asset,work_type,
      assignment_source,assignment_reference,official_number,project_id,contract_id,cost_type)
    values (p_tenant,v_request,v_actor,btrim(p_data->>'title'),btrim(p_data->>'asset'),coalesce(p_data->>'work_type','corrective'),
      p_data->>'source',btrim(p_data->>'reference'),v_official,v_project,v_contract,p_data->>'cost')
    on conflict (tenant_id,request_id) do nothing returning id into v_id;
    if not found then
      select id into v_id from public.operations_orders where tenant_id=p_tenant and request_id=v_request;
      return v_id;
    end if;
  else
    if p_action in ('submit','official','links') then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('wathiq:claims:' || p_tenant::text,0));
    end if;
    select * into v_order from public.operations_orders
      where tenant_id=p_tenant and id=p_id for update;
    if not found then raise exception 'Order unavailable' using errcode='42501'; end if;
    if p_action in ('budget','approve','return','invoice','collect')
      and not public.wathiq_is_finance_approver(p_tenant,'operations_claim',coalesce(v_order.claim_amount,0))
    then raise exception 'Finance approval authority required' using errcode='42501'; end if;

    if p_action in ('official','plan','complete','accept','close','return','invoice','cost')
      and (v_text is null or length(v_text)>1000)
    then raise exception 'Reference or notes required'; end if;

    case
      when p_action='official' and v_order.official_number is null then
        if length(v_text)>200 then raise exception 'Invalid official number'; end if;
        if v_order.claim_status in ('submitted','approved') and exists (
          select 1 from public.project_extracts x join public.projects p
            on p.id=x.project_id and p.tenant_id::text=x.tenant_id::text
          where x.tenant_id::text=p_tenant::text and x.status <> 'cancelled'
            and lower(btrim(p.wo_number))=lower(v_text)
        ) then raise exception 'Active project extract owns this work' using errcode='23505'; end if;
        update public.operations_orders set official_number=v_text where id=p_id;
      when p_action='links' and v_order.claim_status in ('none','returned') then
        v_project := nullif(p_data->>'project','')::bigint;
        v_contract := nullif(p_data->>'contract','')::bigint;
        if v_project is not null and v_project is distinct from v_order.project_id and not exists (
          select 1 from public.projects where id=v_project and tenant_id=p_tenant
        ) then raise exception 'Invalid project'; end if;
        if v_contract is not null and v_contract is distinct from v_order.contract_id and not exists (
          select 1 from public.framework_contracts where id=v_contract and tenant_id=p_tenant
        ) then raise exception 'Invalid contract'; end if;
        update public.operations_orders set project_id=v_project,contract_id=v_contract where id=p_id;
      when p_action='plan' and v_order.execution_status in ('assigned','planned') and p_data->>'date' is not null then
        update public.operations_orders set execution_status='planned',
          scheduled_for=(p_data->>'date')::date,planning_notes=v_text where id=p_id;
      when p_action='start' and (v_order.execution_status='planned' or
        (v_order.execution_status='assigned' and exists (select 1 from public.operations_workflows
          where tenant_id=p_tenant and allow_direct_execution))) then
        update public.operations_orders set execution_status='executing' where id=p_id;
      when p_action='complete' and v_order.execution_status='executing' then
        update public.operations_orders set execution_status='completed',execution_notes=v_text where id=p_id;
      when p_action='accept' and v_order.execution_status='completed' then
        update public.operations_orders set execution_status='accepted',acceptance_reference=v_text where id=p_id;
      when p_action='close' and v_order.execution_status='accepted' then
        update public.operations_orders set execution_status='closed',closure_notes=v_text where id=p_id;
      when p_action='budget' and v_text in ('available','pending','unavailable') and v_order.claim_status <> 'approved' then
        update public.operations_orders set budget_status=v_text where id=p_id;
      when p_action='submit' and v_order.execution_status in ('accepted','closed')
        and v_order.claim_status in ('none','returned') then
        v_amount := (p_data->>'amount')::numeric;
        if v_amount is null or v_amount <= 0 or v_amount >= 10000000000000000 or v_amount = 'NaN'::numeric then
          raise exception 'Invalid amount';
        end if;
        if exists (
          select 1 from public.project_extracts x join public.projects p
            on p.id=x.project_id and p.tenant_id::text=x.tenant_id::text
          where x.tenant_id::text=p_tenant::text and x.status <> 'cancelled'
            and (p.id=v_order.project_id or lower(btrim(p.wo_number))=lower(btrim(v_order.official_number)))
        ) then raise exception 'Active project extract owns this work' using errcode='23505'; end if;
        update public.operations_orders set claim_status='submitted',claim_amount=v_amount,
          claim_submitted_by=v_actor,financial_note=null where id=p_id;
      when p_action in ('approve','return') and v_order.claim_status='submitted'
        and v_actor <> v_order.claim_submitted_by and v_actor <> v_order.created_by then
        if p_action='approve' and (v_order.official_number is null or v_order.budget_status <> 'available') then
          raise exception 'Official order and available budget required';
        end if;
        update public.operations_orders set
          claim_status=case when p_action='approve' then 'approved' else 'returned' end,
          claim_approved_by=case when p_action='approve' then v_actor end, financial_note=v_text
        where id=p_id;
      when p_action='invoice' and v_order.claim_status='approved' and v_order.billing_status='unbilled' then
        select * into v_invoice from public.finance_invoices f
        where f.tenant_id::text=p_tenant::text
          and lower(btrim(f.invoice_number))=lower(v_text)
          and upper(btrim(f.extract_ref))=v_order.internal_ref
          and (v_order.project_id is null or f.project_id=v_order.project_id)
          and f.status in ('مرسلة','مدفوعة','مدفوعة جزئياً')
          and f.subtotal=v_order.claim_amount
          and f.total_amount>=f.subtotal and f.total_amount<10000000000000000
        for share;
        if not found then raise exception 'Matching issued finance invoice required'; end if;
        update public.operations_orders set billing_status='invoiced',
          invoice_reference=v_invoice.invoice_number,invoice_id=v_invoice.id,
          invoiced_amount=v_invoice.total_amount where id=p_id;
      when p_action='collect' and v_order.billing_status='invoiced' then
        v_amount := (p_data->>'amount')::numeric;
        if v_amount is null or v_amount <= v_order.collected_amount or v_amount > v_order.invoiced_amount
          or v_amount='NaN'::numeric then raise exception 'Invalid cumulative collection'; end if;
        update public.operations_orders set collected_amount=v_amount,
          collection_status=case when v_amount=v_order.invoiced_amount then 'collected' else 'partial' end
        where id=p_id;
      when p_action='cost' then
        select * into v_expense from public.finance_expenses f
        where f.tenant_id::text=p_tenant::text and lower(btrim(f.expense_number))=lower(v_text)
          and (f.project_id is null or f.project_id=v_order.project_id)
          and public.wathiq_sensitive_final_status(f.status)
        for share;
        if not found then raise exception 'Matching approved finance expense required'; end if;
        if not public.wathiq_is_finance_approver(p_tenant,'expense',v_expense.total_amount) then
          raise exception 'Finance approval authority required' using errcode='42501';
        end if;
        insert into public.operations_costs(expense_id,order_id,tenant_id,expense_reference,amount,linked_by)
          values(v_expense.id,p_id,p_tenant,v_expense.expense_number,v_expense.total_amount,v_actor);
        v_detail := jsonb_build_object('expense_id',v_expense.id,'amount',v_expense.total_amount);
      else raise exception 'Invalid operations transition' using errcode='22023';
    end case;
  end if;

  if v_id is not null and v_detail is null then
    select to_jsonb(o) into v_detail from public.operations_orders o where o.id=v_id;
  end if;
  insert into public.operations_history (tenant_id,order_id,employee_id,auth_user_id,action,detail)
    values (p_tenant,v_id,v_actor,auth.uid(),p_action,v_detail);
  return v_id;
end;
$$;
revoke all on function public.wathiq_operations_change(uuid,text,bigint,jsonb) from public, anon;
grant execute on function public.wathiq_operations_change(uuid,text,bigint,jsonb) to authenticated;

commit;
