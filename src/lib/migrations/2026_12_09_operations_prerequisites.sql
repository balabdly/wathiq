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


create or replace function public.wathiq_sensitive_final_status(p_status text)
returns boolean language sql immutable set search_path=public as $$
 select coalesce(p_status,'') = any(array[
  'معتمد','معتمدة','مرسل','مرسلة','مدفوع','مدفوعة',
  'مدفوع جزئياً','مدفوعة جزئياً','مرحّل للمالية',
  'مرحّل','مُرحّل','مرحلة للمالية'
 ]);
$$;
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


create trigger wathiq_employee_privilege_guard before insert or update or delete on public.employees for each row execute function public.wathiq_guard_employee_security();
revoke execute on function public.wathiq_current_employee_id(uuid), public.wathiq_is_finance_approver(uuid,text,numeric), public.wathiq_guard_employee_security(), public.wathiq_sensitive_final_status(text) from public,anon;
grant execute on function public.wathiq_current_employee_id(uuid) to authenticated;
commit;
