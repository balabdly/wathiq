begin;

create schema if not exists wathiq_hr_private;
revoke all on schema wathiq_hr_private from public, anon, authenticated;

create table wathiq_hr_private.leave_delegations (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id),
  principal_id bigint not null references public.employees(id) on delete cascade,
  delegate_id bigint not null references public.employees(id) on delete cascade,
  stage text not null check (stage in ('direct', 'department')),
  leave_type text not null check (length(leave_type) between 1 and 80),
  starts_on date not null,
  ends_on date not null,
  revoked_at timestamptz,
  check (principal_id <> delegate_id and ends_on >= starts_on)
);

create index on wathiq_hr_private.leave_delegations (tenant_id, delegate_id, principal_id)
  where revoked_at is null;

create table wathiq_hr_private.leave_decisions (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id),
  leave_id bigint not null,
  actor_id bigint not null,
  principal_id bigint,
  stage text not null,
  decision text not null,
  previous_status text not null,
  next_status text not null,
  decided_at timestamptz not null default clock_timestamp()
);

create function public.wathiq_can_manage_leave_structure(p_tenant uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.employees e
    where e.id = public.wathiq_current_employee_id(p_tenant)
      and e.tenant_id = p_tenant
      and (e.role in ('مدير عام','مدير الموارد البشرية') or to_jsonb(e.permissions) ?| array['hr','employees'])
  )
$$;
revoke all on function public.wathiq_can_manage_leave_structure(uuid) from public, anon;
grant execute on function public.wathiq_can_manage_leave_structure(uuid) to authenticated;

-- Employees keep their own request history. Reviewers use the scoped inbox RPC.
alter table public.hr_leaves enable row level security;
revoke all on public.hr_leaves from public, anon;
create policy hr_leave_history_read on public.hr_leaves as restrictive for select to authenticated
using (
  public.wathiq_can_manage_leave_structure(tenant_id)
  or exists (
    select 1 from public.employees e
    where e.tenant_id = hr_leaves.tenant_id and e.id = public.wathiq_current_employee_id(hr_leaves.tenant_id)
      and to_jsonb(e.permissions) ? 'reports'
  )
  or exists (
    select 1 from public.hr_employees h
    where h.tenant_id = hr_leaves.tenant_id and h.id = hr_leaves.employee_id
      and h.employee_id = public.wathiq_current_employee_id(hr_leaves.tenant_id)
  )
);

-- Approval authorities may only be changed by users who manage HR records.
create policy hr_approval_structure_insert on public.hr_departments as restrictive for insert to authenticated
  with check (public.wathiq_can_manage_leave_structure(tenant_id));
create policy hr_approval_structure_update on public.hr_departments as restrictive for update to authenticated
  using (public.wathiq_can_manage_leave_structure(tenant_id))
  with check (public.wathiq_can_manage_leave_structure(tenant_id));
create policy hr_approval_structure_delete on public.hr_departments as restrictive for delete to authenticated
  using (public.wathiq_can_manage_leave_structure(tenant_id));

create policy hr_approval_employee_insert on public.hr_employees as restrictive for insert to authenticated
  with check (public.wathiq_can_manage_leave_structure(tenant_id));
create policy hr_approval_employee_update on public.hr_employees as restrictive for update to authenticated
  using (public.wathiq_can_manage_leave_structure(tenant_id))
  with check (public.wathiq_can_manage_leave_structure(tenant_id));
create policy hr_approval_employee_delete on public.hr_employees as restrictive for delete to authenticated
  using (public.wathiq_can_manage_leave_structure(tenant_id));

-- Older employee forms copied the department manager into the direct-manager field.
-- Clear those defaults when the department changes manager so they keep following the role.
create function wathiq_hr_private.follow_department_manager()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if exists (select 1 from public.hr_departments d
      where d.tenant_id = old.tenant_id and d.name = old.name and d.id <> old.id) then
    return new;
  end if;
  update public.hr_employees e
     set department = new.name,
         direct_manager = case when e.direct_manager = old.manager_id
                                and new.manager_id is distinct from old.manager_id
                               then null else e.direct_manager end
   where e.tenant_id = old.tenant_id and e.department = old.name
     and (new.name is distinct from old.name or e.direct_manager = old.manager_id);
  return new;
end;
$$;

create trigger hr_follow_department_manager after update of name, manager_id on public.hr_departments
for each row when (old.name is distinct from new.name or old.manager_id is distinct from new.manager_id)
execute function wathiq_hr_private.follow_department_manager();

create function wathiq_hr_private.leave_route(p_tenant uuid, p_employee bigint)
returns table(owner_id bigint, direct_id bigint, department_id bigint)
language sql stable set search_path = ''
as $$
  select h.employee_id,
         coalesce(direct.id, department.id),
         department.id
    from public.hr_employees h
    left join public.employees direct
      on direct.id = h.direct_manager and direct.id is distinct from h.employee_id
     and direct.tenant_id = h.tenant_id and direct.is_active
    left join lateral (
      select min(d.manager_id) as manager_id
      from public.hr_departments d
      where d.tenant_id = h.tenant_id and d.name = h.department
      having count(*) = 1
    ) assigned on true
    left join public.employees department
      on department.id = assigned.manager_id and department.id is distinct from h.employee_id
     and department.tenant_id = h.tenant_id and department.is_active
   where h.id = p_employee and h.tenant_id = p_tenant
$$;

create function wathiq_hr_private.leave_can_decide(
  p_tenant uuid, p_actor bigint, p_owner bigint, p_principal bigint, p_stage text, p_type text
) returns boolean language sql stable set search_path = ''
as $$
  select p_actor is not null and p_actor is distinct from p_owner and (
    exists (select 1 from public.employees e where e.id = p_actor
            and e.tenant_id = p_tenant and e.role = 'مدير عام')
    or p_actor = p_principal
    or exists (
      select 1 from wathiq_hr_private.leave_delegations d
       where d.tenant_id = p_tenant and d.delegate_id = p_actor and d.principal_id = p_principal
         and d.stage = p_stage and d.leave_type = p_type and d.revoked_at is null
         and (now() at time zone 'Asia/Riyadh')::date between d.starts_on and d.ends_on
    )
  ) is true
$$;

create function public.wathiq_leave_inbox(p_tenant uuid)
returns table(id bigint, employee_name text, leave_type text, start_date date, end_date date, days integer, reason text, stage text, delegated boolean)
language sql stable security definer set search_path = ''
as $$
  with actor as (select public.wathiq_current_employee_id(p_tenant) id)
  select l.id, h.name, l.leave_type, l.start_date, l.end_date, l.days, l.reason, s.stage,
         coalesce(a.id <> s.principal and exists (
           select 1 from wathiq_hr_private.leave_delegations d
           where d.tenant_id = p_tenant and d.delegate_id = a.id and d.principal_id = s.principal
             and d.stage = s.stage and d.leave_type = l.leave_type and d.revoked_at is null
             and (now() at time zone 'Asia/Riyadh')::date between d.starts_on and d.ends_on
         ), false)
   from public.hr_leaves l
   join public.hr_employees h on h.id = l.employee_id and h.tenant_id = l.tenant_id
   cross join actor a
   cross join lateral wathiq_hr_private.leave_route(l.tenant_id, l.employee_id) r
   cross join lateral (
     select case when l.status = 'قيد موافقة مدير الإدارة' then 'department' else 'direct' end stage,
            case when l.status = 'قيد موافقة مدير الإدارة' then r.department_id else r.direct_id end principal
   ) s
   where l.tenant_id = p_tenant and l.status in ('بانتظار الموافقة','معلق','قيد موافقة المدير المباشر','قيد موافقة مدير الإدارة')
     and wathiq_hr_private.leave_can_decide(p_tenant, a.id, r.owner_id, s.principal, s.stage, l.leave_type)
   order by l.start_date, l.id
$$;

create function public.wathiq_decide_leave(p_tenant uuid, p_leave bigint, p_stage text, p_decision text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  actor bigint := public.wathiq_current_employee_id(p_tenant);
  request public.hr_leaves;
  route record;
  stage text;
  principal bigint;
  next_status text;
begin
  if actor is null or p_decision is null or p_decision not in ('approve','reject','reset') then
    raise exception 'Invalid leave decision' using errcode = '42501';
  end if;
  -- Resolve after locking the request; repeated or stale-stage actions cannot advance twice.
  select * into request from public.hr_leaves
   where id = p_leave and tenant_id = p_tenant for update;
  if not found then raise exception 'Leave request unavailable' using errcode = '42501'; end if;
  perform 1 from public.hr_departments d join public.hr_employees h
    on h.id = request.employee_id and h.department = d.name and h.tenant_id = d.tenant_id
    where d.tenant_id = p_tenant for share of d;
  perform 1 from public.hr_employees where id = request.employee_id and tenant_id = p_tenant for share;
  select * into route from wathiq_hr_private.leave_route(p_tenant, request.employee_id);
  if not found or actor = route.owner_id then
    raise exception 'Cannot decide your own leave' using errcode = '42501';
  end if;

  if p_decision = 'reset' then
    if not exists (select 1 from public.employees where tenant_id = p_tenant and id = actor and role = 'مدير عام') then
      raise exception 'Only the company director can reopen a leave' using errcode = '42501';
    end if;
    stage := 'reset';
    next_status := case when route.direct_id is null then 'بانتظار الموافقة' else 'قيد موافقة المدير المباشر' end;
    update public.hr_leaves set status = next_status, approved_by = null, direct_manager_id = null,
      dept_manager_id = null, direct_manager_status = null, dept_manager_status = null,
      direct_manager_at = null, dept_manager_at = null, direct_manager_note = null, dept_manager_note = null
      where id = p_leave and tenant_id = p_tenant;
  else
    if request.status not in ('بانتظار الموافقة','معلق','قيد موافقة المدير المباشر','قيد موافقة مدير الإدارة') then
      raise exception 'Leave is already decided' using errcode = '42501';
    end if;
    stage := case when request.status = 'قيد موافقة مدير الإدارة' then 'department' else 'direct' end;
    principal := case when stage = 'department' then route.department_id else route.direct_id end;
    if p_stage is distinct from stage or not wathiq_hr_private.leave_can_decide(
      p_tenant, actor, route.owner_id, principal, stage, request.leave_type
    ) then
      raise exception 'Leave approval assignment changed' using errcode = '42501';
    end if;
    next_status := case when p_decision = 'reject' then 'مرفوض'
      when stage = 'direct' and route.department_id is not null and route.department_id is distinct from route.direct_id
        then 'قيد موافقة مدير الإدارة'
      else 'موافق' end;
    update public.hr_leaves set status = next_status,
      approved_by = case when next_status = 'موافق' then actor else null end,
      direct_manager_id = case when stage = 'direct' then actor else direct_manager_id end,
      direct_manager_status = case when stage = 'direct' then case when p_decision = 'approve' then 'موافق' else 'مرفوض' end else direct_manager_status end,
      direct_manager_at = case when stage = 'direct' then now() else direct_manager_at end,
      dept_manager_id = case when stage = 'department' then actor else dept_manager_id end,
      dept_manager_status = case when stage = 'department' then next_status else dept_manager_status end,
      dept_manager_at = case when stage = 'department' then now() else dept_manager_at end
      where id = p_leave and tenant_id = p_tenant;
  end if;

  insert into wathiq_hr_private.leave_decisions
    (tenant_id, leave_id, actor_id, principal_id, stage, decision, previous_status, next_status)
    values (p_tenant, p_leave, actor, principal, stage, p_decision, request.status, next_status);
  return next_status;
end;
$$;

-- Browser writes can submit or edit a request, while decisions use the locked RPC.
create function wathiq_hr_private.guard_leave_write()
returns trigger language plpgsql set search_path = ''
as $$
declare
  actor bigint;
  target public.hr_leaves;
  hr boolean;
begin
  if current_user not in ('authenticated','anon') then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then target := old; else target := new; end if;
  actor := public.wathiq_current_employee_id(target.tenant_id);
  hr := public.wathiq_can_manage_leave_structure(target.tenant_id);
  if actor is null or not exists (
    select 1 from public.hr_employees e where e.id = target.employee_id and e.tenant_id = target.tenant_id
         and (hr or e.employee_id = actor)
  ) then raise exception 'Leave belongs to another employee' using errcode = '42501'; end if;
  if tg_op = 'DELETE' then
    if not hr or old.status in ('موافق','معتمد','مرفوض','قيد موافقة مدير الإدارة') then
      raise exception 'This leave cannot be deleted' using errcode = '42501';
    end if;
    return old;
  elsif tg_op = 'INSERT' then
    new.status := 'بانتظار الموافقة';
    new.direct_manager_id := null; new.dept_manager_id := null;
    new.direct_manager_status := null; new.dept_manager_status := null;
    new.direct_manager_note := null; new.dept_manager_note := null;
    new.direct_manager_at := null; new.dept_manager_at := null; new.approved_by := null;
  elsif old.status not in ('بانتظار الموافقة','معلق','قيد موافقة المدير المباشر')
    or old.direct_manager_at is not null or old.dept_manager_at is not null
    or (new.id, new.tenant_id, new.employee_id, new.status, new.approved_by,
        new.direct_manager_id, new.direct_manager_status, new.direct_manager_note, new.direct_manager_at,
        new.dept_manager_id, new.dept_manager_status, new.dept_manager_note, new.dept_manager_at)
       is distinct from
       (old.id, old.tenant_id, old.employee_id, old.status, old.approved_by,
        old.direct_manager_id, old.direct_manager_status, old.direct_manager_note, old.direct_manager_at,
        old.dept_manager_id, old.dept_manager_status, old.dept_manager_note, old.dept_manager_at) then
    raise exception 'Use the leave approval workflow' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger hr_leave_write_guard before insert or update or delete on public.hr_leaves
for each row execute function wathiq_hr_private.guard_leave_write();

create function public.wathiq_leave_delegations(p_tenant uuid)
returns table(id bigint, delegate_id bigint, delegate_name text, stage text, leave_type text,
  starts_on date, ends_on date, revoked_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select d.id, d.delegate_id, e.name, d.stage, d.leave_type, d.starts_on, d.ends_on, d.revoked_at
    from wathiq_hr_private.leave_delegations d join public.employees e on e.id = d.delegate_id and e.tenant_id = d.tenant_id
   where d.tenant_id = p_tenant and d.principal_id = public.wathiq_current_employee_id(p_tenant)
   order by d.id desc
$$;

create function public.wathiq_set_leave_delegation(p_tenant uuid, p_delegate bigint, p_stage text,
  p_leave_type text, p_starts_on date, p_ends_on date, p_revoke bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare actor bigint := public.wathiq_current_employee_id(p_tenant);
begin
  if actor is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if p_revoke is not null then
    update wathiq_hr_private.leave_delegations set revoked_at = clock_timestamp()
     where id = p_revoke and tenant_id = p_tenant and principal_id = actor and revoked_at is null;
    if not found then raise exception 'Delegation unavailable' using errcode = '42501'; end if;
    return;
  end if;
  if p_delegate is null or p_delegate = actor
    or p_stage is null or p_stage not in ('direct','department')
    or p_leave_type is null or btrim(p_leave_type) = ''
    or p_starts_on is null or p_ends_on is null or p_ends_on < p_starts_on
    or p_ends_on < (now() at time zone 'Asia/Riyadh')::date
    or not exists (select 1 from public.employees e where e.tenant_id = p_tenant and e.id = p_delegate and e.is_active)
    or not exists (
      select 1 from public.hr_employees h
      cross join lateral wathiq_hr_private.leave_route(p_tenant, h.id) r
      where h.tenant_id = p_tenant and h.is_active
        and actor = case when p_stage = 'direct' then r.direct_id else r.department_id end
    ) then
    raise exception 'Invalid delegation or no current approval mandate' using errcode = '42501';
  end if;
  insert into wathiq_hr_private.leave_delegations
    (tenant_id, principal_id, delegate_id, stage, leave_type, starts_on, ends_on)
    values (p_tenant, actor, p_delegate, p_stage, p_leave_type, p_starts_on, p_ends_on);
end;
$$;

revoke all on function public.wathiq_leave_inbox(uuid), public.wathiq_decide_leave(uuid,bigint,text,text),
  public.wathiq_leave_delegations(uuid), public.wathiq_set_leave_delegation(uuid,bigint,text,text,date,date,bigint)
  from public, anon;
grant execute on function public.wathiq_leave_inbox(uuid), public.wathiq_decide_leave(uuid,bigint,text,text),
  public.wathiq_leave_delegations(uuid), public.wathiq_set_leave_delegation(uuid,bigint,text,text,date,date,bigint)
  to authenticated;

commit;
