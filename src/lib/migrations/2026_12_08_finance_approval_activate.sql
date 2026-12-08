-- PHASE TWO / STAGING ONLY: ENFORCE FINANCIAL APPROVALS AT DATABASE.
-- Prerequisite: 2026_12_08_finance_approval_core.sql is applied and approved.
-- IMPORTANT: DO NOT apply this in production until ALL posting flows have
-- been migrated and tested with normal, HR, finance, GM and delegated users.
-- This guard deliberately FAILS CLOSED; older browser-only approval buttons
-- will be rejected until they are converted to an authorized workflow.
begin;

create or replace function public.wathiq_sensitive_final_status(p_status text)
returns boolean language sql immutable set search_path=public as $$
 select coalesce(p_status,'') = any(array[
  'معتمد','معتمدة','مرسل','مرسلة','مدفوع','مدفوعة',
  'مدفوع جزئياً','مدفوعة جزئياً','مرحّل للمالية',
  'مرحّل','مُرحّل','مرحلة للمالية'
 ]);
$$;

-- SECURITY INVOKER is intentional. Inside a trusted SECURITY DEFINER
-- approval RPC, current_user is postgres; direct REST data writes have
-- current_user=authenticated. The trusted RPC checks the actual signed JWT,
-- employee, tenant, scope, amount and valid delegation before writes.
create or replace function public.wathiq_guard_financial_write()
returns trigger language plpgsql security invoker
set search_path=public,pg_temp as $$
declare v_old_status text;
  v_new_status text;
  v_old_data jsonb;
  v_new_data jsonb;
begin
  if current_user in ('postgres','service_role','supabase_admin') then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if current_user <> 'authenticated' then
    raise exception 'Authenticated session required for finance changes'
      using errcode='42501';
  end if;
  if tg_op='DELETE' then
    v_old_status:=to_jsonb(old)->>'status';
    if public.wathiq_sensitive_final_status(v_old_status) then
      raise exception 'Cannot delete an approved financial record'
        using errcode='42501';
    end if;
    return old;
  end if;
  v_new_data:=to_jsonb(new);
  v_new_status:=v_new_data->>'status';
  if tg_op='INSERT' then
    if public.wathiq_sensitive_final_status(v_new_status) then
      raise exception 'Only a trusted approval service may create approved financial documents'
        using errcode='42501';
    end if;
    return new;
  end if;
  v_old_data:=to_jsonb(old);
  v_old_status:=v_old_data->>'status';
  if public.wathiq_sensitive_final_status(v_old_status) then
    if v_new_status is distinct from v_old_status then
      raise exception 'Approved financial status cannot be downgraded or rewritten directly'
        using errcode='42501';
    end if;
    if (v_new_data - 'status') is distinct from (v_old_data - 'status') then
      raise exception 'Approved financial data is immutable; use a documented reversal'
        using errcode='42501';
    end if;
  end if;
  if public.wathiq_sensitive_final_status(v_new_status)
      and v_old_status is distinct from v_new_status then
    raise exception 'Financial approval must use trusted RPC and delegated authority'
      using errcode='42501';
  end if;
  if v_old_status='بانتظار اعتماد المالية' then
    if v_new_data is distinct from v_old_data then
      raise exception 'Submitted financial document is locked pending Finance decision'
        using errcode='42501';
    end if;
  end if;
  return new;
end;
$$;

-- Prevent role, password, tenant, authorization or owner impersonation,
-- including authenticated direct UPDATE via DevTools or crafted REST calls.
create or replace function public.wathiq_guard_employee_security()
returns trigger language plpgsql security invoker
set search_path=public,pg_temp as $$
declare v_actor bigint;
  v_role text;
  v_owner boolean;
  v_tenant uuid;
  v_sensitive boolean;
begin
  if current_user in ('postgres','service_role','supabase_admin') then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if current_user <> 'authenticated' then
    raise exception 'Unauthorized login account change' using errcode='42501';
  end if;
  if tg_op='DELETE' then v_tenant:=old.tenant_id;
  elsif tg_op='INSERT' then v_tenant:=new.tenant_id;
  else v_tenant:=old.tenant_id; end if;
  v_actor:=public.wathiq_current_employee_id(v_tenant);
  if v_actor is null then
    raise exception 'Unauthenticated actor cannot change company logins'
      using errcode='42501';
  end if;
  select coalesce(is_tenant_owner,false),role into v_owner,v_role
    from public.employees where id=v_actor and tenant_id=v_tenant and is_active=true;

  if tg_op='INSERT' or tg_op='DELETE' then
    if not(v_owner or coalesce(v_role,'')='مدير عام') then
      raise exception 'Only company director can create or delete logins'
        using errcode='42501';
    end if;
    if tg_op='DELETE' then
      if old.is_tenant_owner then
        raise exception 'Tenant owner login cannot be deleted directly'
          using errcode='42501';
      end if;
      return old;
    end if;
    if new.is_tenant_owner and not v_owner then
      raise exception 'Only tenant owner can appoint another tenant owner'
        using errcode='42501';
    end if;
    return new;
  end if;
  if new.id is distinct from old.id or new.tenant_id is distinct from old.tenant_id then
    raise exception 'Login identity and tenant are immutable' using errcode='42501';
  end if;
  v_sensitive := new.role is distinct from old.role
      or new.permissions is distinct from old.permissions
      or new.is_tenant_owner is distinct from old.is_tenant_owner
      or new.is_active is distinct from old.is_active
      or new.password is distinct from old.password
      or new.username is distinct from old.username
      or new.hr_employee_id is distinct from old.hr_employee_id;
  if v_sensitive and not(v_owner or coalesce(v_role,'')='مدير عام') then
    raise exception 'Only company director may change login privileges or credentials'
      using errcode='42501';
  end if;
  if new.is_tenant_owner and not old.is_tenant_owner and not v_owner then
    raise exception 'Tenant ownership cannot be granted by a delegated director'
      using errcode='42501';
  end if;
  return new;
end;
$$;

create or replace function public.wathiq_guard_payroll_editor()
returns trigger language plpgsql security invoker
set search_path=public,pg_temp as $$
declare v_id bigint;
  v_role text;
  v_owner boolean;
  v_tenant uuid;
begin
  if current_user in ('postgres','service_role','supabase_admin') then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if current_user <> 'authenticated' then
    raise exception 'Unauthorized payroll write' using errcode='42501';
  end if;
  if tg_op='DELETE' then v_tenant:=old.tenant_id;
  else v_tenant:=new.tenant_id; end if;
  v_id:=public.wathiq_current_employee_id(v_tenant);
  if v_id is null then raise exception 'Unauthenticated payroll editor' using errcode='42501'; end if;
  select role,coalesce(is_tenant_owner,false) into v_role,v_owner
    from public.employees where id=v_id and tenant_id=v_tenant and is_active=true;
  if not(v_owner or coalesce(v_role,'') in (
      'مدير عام','مدير المالية','مدير مالي','المدير المالي',
      'مدير الموارد البشرية','مدير HR'
  )) then
    raise exception 'Payroll data may be maintained only by authorized HR or Finance'
      using errcode='42501';
  end if;
  -- An HR editor must not alter a payroll line after the run was sent
  -- for finance approval (even if the line itself still says 'مسودة').
  if tg_table_name='hr_payroll' then
    if tg_op='DELETE' then
      if old.run_id is not null and exists(
        select 1 from public.hr_payroll_runs r
        where r.id=old.run_id and r.tenant_id=old.tenant_id
          and r.status<>'مسودة'
      ) then
        raise exception 'Submitted/approved payroll lines are immutable'
          using errcode='42501';
      end if;
    elsif tg_op='UPDATE' then
      if old.run_id is not null and exists(
        select 1 from public.hr_payroll_runs r
        where r.id=old.run_id and r.tenant_id=old.tenant_id
          and r.status<>'مسودة'
      ) then
        raise exception 'Payroll run is pending Finance decision'
          using errcode='42501';
      end if;
    elsif tg_op='INSERT' and new.run_id is not null and exists(
      select 1 from public.hr_payroll_runs r
      where r.id=new.run_id and r.tenant_id=new.tenant_id
        and r.status<>'مسودة'
    ) then
      raise exception 'Cannot add lines to a submitted payroll'
        using errcode='42501';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.wathiq_guard_termination()
returns trigger language plpgsql security invoker
set search_path=public,pg_temp as $$
begin
  if current_user in ('postgres','service_role','supabase_admin') then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if current_user <> 'authenticated' then
    raise exception 'Unauthorized termination' using errcode='42501';
  end if;
  if tg_op='DELETE' then
    if old.status<>'مؤقت' then raise exception 'Cannot delete finalized termination' using errcode='42501'; end if;
    return old;
  end if;
  if new.status<>'مؤقت' then
    raise exception 'Only the trusted finalization workflow may complete a termination'
      using errcode='42501';
  end if;
  return new;
end;
$$;

-- Attaches to current known sensitive status tables. Tables with different
-- status semantics require tailored integration tests before rollout.
do $$
declare t text;
begin
  foreach t in array array[
    'finance_expenses','finance_purchase_orders','finance_vendor_invoices',
    'finance_invoices','finance_treasury','finance_journal_entries',
    'finance_credit_notes','finance_debit_notes','finance_purchase_returns',
    'hr_payroll','hr_payroll_runs','hr_settlements','hr_leave_compensations'
  ] loop
    if to_regclass('public.'||t) is null then
      raise exception 'Expected table missing: %',t;
    end if;
    execute format('drop trigger if exists wathiq_financial_approval_guard on public.%I',t);
    execute format(
      'create trigger wathiq_financial_approval_guard before insert or update or delete on public.%I for each row execute function public.wathiq_guard_financial_write()',t
    );
  end loop;
end $$;
drop trigger if exists wathiq_employee_privilege_guard on public.employees;
create trigger wathiq_employee_privilege_guard
before insert or update or delete on public.employees for each row
execute function public.wathiq_guard_employee_security();

drop trigger if exists wathiq_payroll_editor_guard on public.hr_payroll;
create trigger wathiq_payroll_editor_guard
before insert or update or delete on public.hr_payroll for each row
execute function public.wathiq_guard_payroll_editor();
drop trigger if exists wathiq_payroll_run_editor_guard on public.hr_payroll_runs;
create trigger wathiq_payroll_run_editor_guard
before insert or update or delete on public.hr_payroll_runs for each row
execute function public.wathiq_guard_payroll_editor();

drop trigger if exists wathiq_termination_finalization_guard on public.hr_terminations;
create trigger wathiq_termination_finalization_guard
before insert or update or delete on public.hr_terminations for each row
execute function public.wathiq_guard_termination();
commit;
