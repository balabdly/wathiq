-- WATHIQ FINANCE & HR APPROVAL CORE (STAGING FIRST)
-- Do not execute against production without backup, role matrix UAT, and
-- deploying all client changes. Activation triggers are in a SEPARATE script.
-- This file creates tables + trusted functions only. No business data changed.
begin;

create table if not exists public.wathiq_finance_delegations (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  delegate_employee_id bigint not null,
  granted_by_employee_id bigint not null,
  scope text not null check (scope in (
    '*','payroll_run','settlement','leave_compensation','purchase_order',
    'vendor_invoice','expense','treasury','treasury_transfer','journal','invoice',
    'purchase_return','credit_note','debit_note'
  )),
  max_amount numeric(18,2) not null check (max_amount >= 0),
  valid_from timestamptz not null,
  valid_until timestamptz not null check (valid_until > valid_from),
  active boolean not null default true,
  reason text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint no_finance_self_delegation check (delegate_employee_id <> granted_by_employee_id)
);
create index if not exists idx_wathiq_delegations_active
  on public.wathiq_finance_delegations(tenant_id,delegate_employee_id,scope,valid_until)
  where active and revoked_at is null;
alter table public.wathiq_finance_delegations enable row level security;
revoke all on public.wathiq_finance_delegations from anon, authenticated;
-- Deliberately no authenticated RLS policy: grant/revoke only via trusted RPC.

create table if not exists public.wathiq_finance_approval_audit (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  entity_type text not null,
  entity_id bigint not null,
  action text not null,
  before_status text,
  after_status text,
  amount numeric,
  actor_employee_id bigint,
  actor_auth_user_id uuid,
  request_source text not null,
  happened_at timestamptz not null default clock_timestamp(),
  details jsonb not null default '{}'::jsonb
);
create index if not exists idx_wathiq_approval_audit
 on public.wathiq_finance_approval_audit(tenant_id, entity_type,entity_id,happened_at desc);
alter table public.wathiq_finance_approval_audit enable row level security;
revoke all on public.wathiq_finance_approval_audit from anon, authenticated;

-- The JWT is issued by Supabase Auth and app_metadata is set ONLY by admin API
-- at login. Identity is bound to a currently active employee in the same tenant.
create or replace function public.wathiq_current_employee_id(p_tenant uuid)
returns bigint language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare v_id bigint;
  v_claim_tenant text;
begin
  if auth.uid() is null then return null; end if;
  v_claim_tenant := auth.jwt()->'app_metadata'->>'tenant_id';
  if v_claim_tenant is null or v_claim_tenant <> p_tenant::text then return null; end if;
  begin
    v_id := (auth.jwt()->'app_metadata'->>'employee_id')::bigint;
  exception when invalid_text_representation then return null;
  end;
  if exists (select 1 from public.employees e
             where e.id=v_id and e.tenant_id=p_tenant and e.is_active is true) then
    return v_id;
  end if;
  return null;
end;
$$;

create or replace function public.wathiq_is_finance_approver(
  p_tenant uuid, p_scope text, p_amount numeric
)
returns boolean language plpgsql stable security definer
set search_path = public, pg_temp as $$
declare v_actor bigint;
  v_role text;
  v_owner boolean;
begin
  v_actor := public.wathiq_current_employee_id(p_tenant);
  if v_actor is null or p_amount is null or p_amount < 0 then return false; end if;
  select role, coalesce(is_tenant_owner,false)
    into v_role,v_owner from public.employees
    where id=v_actor and tenant_id=p_tenant and is_active=true;
  if v_owner or coalesce(v_role,'') in ('مدير عام','مدير المالية','مدير مالي','المدير المالي') then
    return true;
  end if;
  return exists(
    select 1 from public.wathiq_finance_delegations d
    where d.tenant_id=p_tenant and d.delegate_employee_id=v_actor
      and d.active=true and d.revoked_at is null
      and (d.scope=p_scope or d.scope='*')
      and d.max_amount >= p_amount
      and d.valid_from <= now() and d.valid_until > now()
      and exists(select 1 from public.employees g
        where g.id=d.granted_by_employee_id and g.tenant_id=p_tenant and g.is_active=true
          and (g.is_tenant_owner or g.role='مدير عام'))
  );
end;
$$;

create or replace function public.wathiq_grant_finance_delegation(
  p_delegate bigint,p_scope text,p_max_amount numeric,
  p_valid_from timestamptz,p_valid_until timestamptz,p_reason text
)
returns bigint language plpgsql security definer
set search_path = public,pg_temp as $$
declare v_tenant uuid;
  v_actor bigint;
  v_owner boolean;
  v_role text;
  v_id bigint;
begin
  v_tenant := (auth.jwt()->'app_metadata'->>'tenant_id')::uuid;
  v_actor := public.wathiq_current_employee_id(v_tenant);
  if v_actor is null then raise exception 'Not authenticated'; end if;
  select coalesce(is_tenant_owner,false),role into v_owner,v_role
    from public.employees where id=v_actor and tenant_id=v_tenant and is_active=true;
  if not(v_owner or coalesce(v_role,'')='مدير عام') then
    raise exception 'Only company director may delegate finance approval';
  end if;
  if p_delegate=v_actor or p_scope not in (
      '*','payroll_run','settlement','leave_compensation','purchase_order',
      'vendor_invoice','expense','treasury','treasury_transfer','journal','invoice',
      'purchase_return','credit_note','debit_note'
    ) or p_max_amount is null or p_max_amount<0
      or p_valid_from is null or p_valid_until<=p_valid_from
      or nullif(trim(p_reason),'') is null then
    raise exception 'Invalid finance delegation';
  end if;
  if not exists(select 1 from public.employees
      where id=p_delegate and tenant_id=v_tenant and is_active=true) then
    raise exception 'Delegate is not a current active employee in this company';
  end if;
  insert into public.wathiq_finance_delegations
    (tenant_id,delegate_employee_id,granted_by_employee_id,scope,max_amount,
     valid_from,valid_until,reason)
    values(v_tenant,p_delegate,v_actor,p_scope,p_max_amount,
           p_valid_from,p_valid_until,p_reason)
    returning id into v_id;
  insert into public.wathiq_finance_approval_audit
    (tenant_id,entity_type,entity_id,action,actor_employee_id,actor_auth_user_id,
     request_source,details)
    values(v_tenant,'finance_delegation',v_id,'grant',v_actor,auth.uid(),'rpc',
       jsonb_build_object('delegate',p_delegate,'scope',p_scope,
         'max_amount',p_max_amount,'valid_until',p_valid_until));
  return v_id;
end;
$$;

create or replace function public.wathiq_revoke_finance_delegation(p_id bigint)
returns boolean language plpgsql security definer
set search_path = public,pg_temp as $$
declare v_tenant uuid;
  v_actor bigint;
  v_owner boolean;
  v_role text;
begin
  v_tenant := (auth.jwt()->'app_metadata'->>'tenant_id')::uuid;
  v_actor := public.wathiq_current_employee_id(v_tenant);
  if v_actor is null then raise exception 'Not authenticated'; end if;
  select coalesce(is_tenant_owner,false),role into v_owner,v_role
    from public.employees where id=v_actor and tenant_id=v_tenant;
  if not(v_owner or coalesce(v_role,'')='مدير عام') then raise exception 'Not authorized'; end if;
  update public.wathiq_finance_delegations
    set active=false,revoked_at=now()
    where id=p_id and tenant_id=v_tenant and active=true;
  if not found then return false; end if;
  insert into public.wathiq_finance_approval_audit
    (tenant_id,entity_type,entity_id,action,actor_employee_id,actor_auth_user_id,
     request_source)
    values(v_tenant,'finance_delegation',p_id,'revoke',v_actor,auth.uid(),'rpc');
  return true;
end;
$$;

-- Approve only a PREPARED, submitted record. This whole function is one
-- database transaction, including payroll head and children.
create or replace function public.wathiq_approve_financial(
  p_entity text,p_id bigint
)
returns boolean language plpgsql security definer
set search_path = public,pg_temp as $$
declare v_table text;
  v_amount_col text;
  v_approved_status text;
  v_scope text;
  v_tenant_text text;
  v_status text;
  v_amount numeric;
  v_actor bigint;
  v_rows int;
  v_count int;
  v_expected int;
begin
  case p_entity
    when 'payroll_run' then v_table:='hr_payroll_runs';v_amount_col:='total_net';v_approved_status:='معتمد';
    when 'settlement' then v_table:='hr_settlements';v_amount_col:='net_settlement';v_approved_status:='معتمد';
    when 'leave_compensation' then v_table:='hr_leave_compensations';v_amount_col:='total_amount';v_approved_status:='معتمد';
    when 'purchase_order' then v_table:='finance_purchase_orders';v_amount_col:='total_amount';v_approved_status:='مرسل';
    when 'vendor_invoice' then v_table:='finance_vendor_invoices';v_amount_col:='total_amount';v_approved_status:='معتمدة';
    when 'expense' then v_table:='finance_expenses';v_amount_col:='total_amount';v_approved_status:='معتمد';
    when 'treasury' then v_table:='finance_treasury';v_amount_col:='amount';v_approved_status:='معتمد';
    when 'journal' then v_table:='finance_journal_entries';v_amount_col:='total_debit';v_approved_status:='معتمد';
    when 'invoice' then v_table:='finance_invoices';v_amount_col:='total_amount';v_approved_status:='مرسلة';
    else raise exception 'Unsupported financial approval type';
  end case;
  v_scope:=p_entity;
  execute format('select tenant_id::text,status,%I from public.%I where id=$1 for update',
    v_amount_col,v_table)
    into v_tenant_text,v_status,v_amount using p_id;
  if v_tenant_text is null then raise exception 'Document not found'; end if;
  v_actor:=public.wathiq_current_employee_id(v_tenant_text::uuid);
  if not public.wathiq_is_finance_approver(v_tenant_text::uuid,v_scope,coalesce(v_amount,0)) then
    raise exception 'Approval requires CFO, company director or active scoped delegate';
  end if;
  if v_status <> 'بانتظار اعتماد المالية' then
    raise exception 'Document must be reviewed and submitted to Finance before approval';
  end if;

  if p_entity='payroll_run' then
    select employee_count into v_expected from public.hr_payroll_runs
      where id=p_id and tenant_id=v_tenant_text::uuid;
    select count(*) into v_count from public.hr_payroll
      where run_id=p_id and tenant_id=v_tenant_text::uuid
        and status='مسودة';
    if v_count=0 or v_count <> v_expected then
      raise exception 'Payroll rows do not match the reviewed head; do not partially approve';
    end if;
    update public.hr_payroll set status='معتمد'
      where run_id=p_id and tenant_id=v_tenant_text::uuid and status='مسودة';
    update public.hr_payroll_runs
      set status='معتمد',approved_by=v_actor::integer,approved_at=clock_timestamp()
      where id=p_id and tenant_id=v_tenant_text::uuid;
  else
    execute format('update public.%I set status=$1 where id=$2 and tenant_id::text=$3',
      v_table)
      using v_approved_status,p_id,v_tenant_text;
    get diagnostics v_rows=row_count;
    if v_rows<>1 then raise exception 'Approval update failed'; end if;
  end if;
  insert into public.wathiq_finance_approval_audit
    (tenant_id,entity_type,entity_id,action,before_status,after_status,
     amount,actor_employee_id,actor_auth_user_id,request_source)
     values (v_tenant_text::uuid,p_entity,p_id,'approve',v_status,
       v_approved_status,v_amount,v_actor,auth.uid(),'rpc');
  return true;
end;
$$;

-- Termination FINALIZATION is not the same as merely SAVING an HR draft.
-- The GM's act finalizes the record and disables BOTH active staff records
-- in the SAME database transaction.
create or replace function public.wathiq_finalize_termination(p_termination_id bigint)
returns boolean language plpgsql security definer
set search_path = public,pg_temp as $$
declare v_tenant uuid;
  v_actor bigint;
  v_owner boolean;
  v_role text;
  v_record public.hr_terminations%rowtype;
begin
  v_tenant:=(auth.jwt()->'app_metadata'->>'tenant_id')::uuid;
  v_actor:=public.wathiq_current_employee_id(v_tenant);
  if v_actor is null then raise exception 'Not authenticated'; end if;
  select coalesce(is_tenant_owner,false),role into v_owner,v_role
  from public.employees where id=v_actor and tenant_id=v_tenant and is_active=true;
  if not (v_owner or coalesce(v_role,'')='مدير عام') then
    raise exception 'Only the company director can finalize employment termination';
  end if;
  select * into v_record from public.hr_terminations
   where id=p_termination_id and tenant_id=v_tenant for update;
  if not found or v_record.status <> 'مؤقت' then
    raise exception 'Only a reviewed draft termination may be finalized';
  end if;
  if v_record.hr_employee_id is null or v_record.last_working_day is null then
    raise exception 'Incomplete termination';
  end if;
  update public.hr_terminations set status='نهائي'
    where id=p_termination_id and tenant_id=v_tenant;
  update public.hr_employees set is_active=false
    where id=v_record.hr_employee_id and tenant_id=v_tenant;
  if not found then raise exception 'Missing HR employee; abort termination'; end if;
  if v_record.employee_id is not null then
    update public.employees set is_active=false
      where id=v_record.employee_id and tenant_id=v_tenant;
    if not found then raise exception 'Missing login account; abort termination'; end if;
  end if;
  insert into public.wathiq_finance_approval_audit
    (tenant_id,entity_type,entity_id,action,before_status,after_status,
     actor_employee_id,actor_auth_user_id,request_source)
    values(v_tenant,'termination',p_termination_id,'finalize',
       'مؤقت','نهائي',v_actor,auth.uid(),'rpc');
  return true;
end;
$$;

-- Reject a finance submission atomically with a mandatory documented reason.
-- Rejection returns the document to an editable draft; no payment is posted.
create or replace function public.wathiq_reject_financial(
  p_entity text,p_id bigint,p_reason text
) returns boolean language plpgsql security definer
set search_path=public,pg_temp as $$
declare v_table text;
  v_amount_col text;
  v_tenant_text text;
  v_old_status text;
  v_amount numeric;
  v_actor bigint;
begin
  if nullif(trim(coalesce(p_reason,'')),'') is null then
    raise exception 'Rejection reason is required';
  end if;
  case p_entity
    when 'payroll_run' then v_table:='hr_payroll_runs';v_amount_col:='total_net';
    when 'settlement' then v_table:='hr_settlements';v_amount_col:='net_settlement';
    when 'leave_compensation' then v_table:='hr_leave_compensations';v_amount_col:='total_amount';
    when 'purchase_order' then v_table:='finance_purchase_orders';v_amount_col:='total_amount';
    when 'vendor_invoice' then v_table:='finance_vendor_invoices';v_amount_col:='total_amount';
    when 'expense' then v_table:='finance_expenses';v_amount_col:='total_amount';
    when 'treasury' then v_table:='finance_treasury';v_amount_col:='amount';
    when 'journal' then v_table:='finance_journal_entries';v_amount_col:='total_debit';
    when 'invoice' then v_table:='finance_invoices';v_amount_col:='total_amount';
    else raise exception 'Unsupported financial approval type';
  end case;
  execute format('select tenant_id::text,status,%I from public.%I where id=$1 for update',
    v_amount_col,v_table)
    into v_tenant_text,v_old_status,v_amount using p_id;
  if v_tenant_text is null then raise exception 'Document not found'; end if;
  v_actor:=public.wathiq_current_employee_id(v_tenant_text::uuid);
  if not public.wathiq_is_finance_approver(v_tenant_text::uuid,p_entity,coalesce(v_amount,0)) then
    raise exception 'Rejection requires CFO, company director or scoped delegate';
  end if;
  if v_old_status <> 'بانتظار اعتماد المالية' then
    raise exception 'Only submitted documents can be rejected';
  end if;
  if p_entity='payroll_run' then
    update public.hr_payroll_runs
      set status='مسودة',rejection_note=left(trim(p_reason),1000),
       approved_by=null,approved_at=null
      where id=p_id and tenant_id=v_tenant_text::uuid;
  else
    execute format('update public.%I set status=$1 where id=$2 and tenant_id::text=$3',
      v_table) using 'مسودة',p_id,v_tenant_text;
  end if;
  insert into public.wathiq_finance_approval_audit(
    tenant_id,entity_type,entity_id,action,before_status,after_status,
    amount,actor_employee_id,actor_auth_user_id,request_source,details)
    values(v_tenant_text::uuid,p_entity,p_id,'reject',v_old_status,'مسودة',
      v_amount,v_actor,auth.uid(),'rpc',
      jsonb_build_object('reason',left(trim(p_reason),1000)));
  return true;
end;
$$;

-- UI optimization: fetch active authority once for the current signed-in actor.
-- This is presentation ONLY; the approval RPC always verifies authorization again.
create or replace function public.wathiq_my_finance_approval_authority()
returns jsonb language plpgsql stable security definer
set search_path=public,pg_temp as $$
declare v_tenant uuid;
  v_actor bigint;
  v_owner boolean;
  v_role text;
  v_delegations jsonb;
begin
  if auth.uid() is null or (auth.jwt()->'app_metadata'->>'tenant_id') is null then
    return jsonb_build_object('director',false,'delegations','[]'::jsonb);
  end if;
  v_tenant:=(auth.jwt()->'app_metadata'->>'tenant_id')::uuid;
  v_actor:=public.wathiq_current_employee_id(v_tenant);
  if v_actor is null then
    return jsonb_build_object('director',false,'delegations','[]'::jsonb);
  end if;
  select coalesce(is_tenant_owner,false),role into v_owner,v_role
    from public.employees where tenant_id=v_tenant and id=v_actor and is_active=true;
  select coalesce(jsonb_agg(jsonb_build_object('scope',d.scope,
     'maxAmount',d.max_amount,'validUntil',d.valid_until)),'[]'::jsonb)
    into v_delegations
    from public.wathiq_finance_delegations d
    where d.tenant_id=v_tenant and d.delegate_employee_id=v_actor
      and d.active=true and d.revoked_at is null
      and now() between d.valid_from and d.valid_until
      and exists(select 1 from public.employees e
        where e.id=d.granted_by_employee_id and e.tenant_id=v_tenant and e.is_active=true
          and (e.is_tenant_owner or e.role='مدير عام'));
  return jsonb_build_object('director',v_owner or coalesce(v_role,'') in (
    'مدير عام','مدير المالية','مدير مالي','المدير المالي'
  ),'delegations',v_delegations);
end;
$$;

-- Explicitly remove PUBLIC execute on trusted mutators.
revoke all on function public.wathiq_grant_finance_delegation(
  bigint,text,numeric,timestamptz,timestamptz,text) from public,anon;
revoke all on function public.wathiq_revoke_finance_delegation(bigint) from public,anon;
revoke all on function public.wathiq_approve_financial(text,bigint) from public,anon;
revoke all on function public.wathiq_reject_financial(text,bigint,text) from public,anon;
revoke all on function public.wathiq_finalize_termination(bigint) from public,anon;
grant execute on function public.wathiq_grant_finance_delegation(
  bigint,text,numeric,timestamptz,timestamptz,text) to authenticated;
grant execute on function public.wathiq_revoke_finance_delegation(bigint) to authenticated;
grant execute on function public.wathiq_approve_financial(text,bigint) to authenticated;
grant execute on function public.wathiq_reject_financial(text,bigint,text) to authenticated;
grant execute on function public.wathiq_finalize_termination(bigint) to authenticated;
revoke execute on function public.wathiq_my_finance_approval_authority() from public,anon;
grant execute on function public.wathiq_my_finance_approval_authority() to authenticated;
-- Internal predicate functions are not exposed as business mutations.
revoke execute on function public.wathiq_current_employee_id(uuid) from anon;
revoke execute on function public.wathiq_is_finance_approver(uuid,text,numeric) from anon;
commit;
