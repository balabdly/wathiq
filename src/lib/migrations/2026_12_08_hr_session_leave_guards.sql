-- WATHIQ STAGING MIGRATION: enforce active sessions and hierarchical leave approvals.
-- Apply AFTER approval_core.sql, BEFORE approval_activate.sql, in an isolated
-- staging clone. These triggers must not be attached to live production without
-- testing the HR application and all employee onboarding workflows.
begin;

-- Close the gap where disabling employees.is_active only affected login:
-- every tenant RLS check also requires the actor to remain ACTIVE.
-- SECURITY DEFINER avoids recursive RLS when the employees table itself
-- invokes wathiq_tenant_match in its policy.
create or replace function public.wathiq_tenant_match(p_tenant_id text)
returns boolean language sql stable security definer
set search_path=public,pg_temp as $$
  select auth.uid() is not null
    and p_tenant_id=auth.jwt()->'app_metadata'->>'tenant_id'
    and exists(
      select 1 from public.employees e
      where e.tenant_id::text=p_tenant_id
        and e.id::text=auth.jwt()->'app_metadata'->>'employee_id'
        and e.is_active is true
    );
$$;

create or replace function public.wathiq_is_hr_actor(p_tenant uuid)
returns boolean language plpgsql stable security definer
set search_path=public,pg_temp as $$
declare v_actor bigint;
  v_role text;
  v_owner boolean;
begin
  v_actor:=public.wathiq_current_employee_id(p_tenant);
  if v_actor is null then return false; end if;
  select role,coalesce(is_tenant_owner,false) into v_role,v_owner
    from public.employees where id=v_actor and tenant_id=p_tenant and is_active=true;
  return coalesce(v_owner,false) or coalesce(v_role,'') in ('مدير عام','مدير الموارد البشرية','مدير HR');
end;
$$;

create or replace function public.wathiq_guard_hr_employee_write()
returns trigger language plpgsql security invoker
set search_path=public,pg_temp as $$
declare v_tenant uuid;
  v_sensitive boolean;
begin
  if current_user in ('postgres','service_role','supabase_admin') then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if current_user <> 'authenticated' then raise exception 'Unauthorized employee change' using errcode='42501'; end if;
  if tg_op='DELETE' then v_tenant:=old.tenant_id; else v_tenant:=new.tenant_id; end if;
  if not public.wathiq_is_hr_actor(v_tenant) then
    raise exception 'HR employee records may only be changed by authorized HR'
       using errcode='42501';
  end if;
  if tg_op='UPDATE' then
    if old.id<>new.id or old.tenant_id<>new.tenant_id
       or old.employee_id is distinct from new.employee_id then
      raise exception 'Protected employee identifiers cannot be changed' using errcode='42501';
    end if;
    v_sensitive := old.basic_salary is distinct from new.basic_salary
       or old.housing_allow is distinct from new.housing_allow
       or old.transport_allow is distinct from new.transport_allow
       or old.other_allow is distinct from new.other_allow
       or old.iban is distinct from new.iban;
    if v_sensitive
       and not public.wathiq_is_finance_approver(v_tenant,'payroll_run',
         greatest(coalesce(new.basic_salary,0)+coalesce(new.housing_allow,0)+
           coalesce(new.transport_allow,0)+coalesce(new.other_allow,0),0))
    then
      raise exception 'Changes to pay or bank details require financial authorization'
         using errcode='42501';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.wathiq_guard_hr_leave_change()
returns trigger language plpgsql security invoker
set search_path=public,pg_temp as $$
declare v_actor bigint;
  v_is_hr boolean;
  v_hr_employee_id int;
  v_direct int;
  v_dept int;
  v_dept_name text;
  v_authorized boolean;
  v_sensitive boolean;
begin
  if current_user in ('postgres','service_role','supabase_admin') then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if current_user<>'authenticated' then raise exception 'Invalid actor' using errcode='42501'; end if;
  if tg_op='DELETE' then
    v_actor:=public.wathiq_current_employee_id(old.tenant_id);
    v_is_hr:=public.wathiq_is_hr_actor(old.tenant_id);
    select e.hr_employee_id into v_hr_employee_id from public.employees e
      where e.id=v_actor and e.tenant_id=old.tenant_id;
    if old.status not in ('بانتظار الموافقة','قيد موافقة المدير المباشر')
      or (not v_is_hr and v_hr_employee_id is distinct from old.employee_id)
    then raise exception 'Cannot delete an approved or reviewed leave' using errcode='42501'; end if;
    return old;
  end if;
  v_actor:=public.wathiq_current_employee_id(new.tenant_id);
  if v_actor is null then raise exception 'Invalid signed employee' using errcode='42501'; end if;
  v_is_hr:=public.wathiq_is_hr_actor(new.tenant_id);
  select hr_employee_id into v_hr_employee_id from public.employees
     where id=v_actor and tenant_id=new.tenant_id;
  if tg_op='INSERT' then
    if not v_is_hr and v_hr_employee_id is distinct from new.employee_id then
      raise exception 'Employee can submit leave only for own HR profile' using errcode='42501';
    end if;
    select direct_manager,department into v_direct,v_dept_name
       from public.hr_employees where id=new.employee_id and tenant_id=new.tenant_id;
    if not found then raise exception 'Unknown employee'; end if;
    select manager_id into v_dept from public.hr_departments
      where tenant_id=new.tenant_id and name=v_dept_name limit 1;
    if new.direct_manager_id is distinct from v_direct
       or new.dept_manager_id is distinct from v_dept then
      raise exception 'Approver snapshot does not match current HR hierarchy' using errcode='42501';
    end if;
    if (v_direct is not null and new.status<>'قيد موافقة المدير المباشر')
       or (v_direct is null and v_dept is not null and new.status<>'قيد موافقة مدير الإدارة')
       or (v_direct is null and v_dept is null and new.status<>'بانتظار الموافقة') then
      raise exception 'Invalid initial leave approval state' using errcode='42501';
    end if;
    return new;
  end if;
  if new.tenant_id is distinct from old.tenant_id
     or new.employee_id is distinct from old.employee_id
     or new.direct_manager_id is distinct from old.direct_manager_id
     or new.dept_manager_id is distinct from old.dept_manager_id then
    raise exception 'Leave approval chain identifiers are immutable' using errcode='42501';
  end if;
  v_sensitive := new.start_date is distinct from old.start_date
      or new.end_date is distinct from old.end_date
      or new.days is distinct from old.days
      or new.leave_type is distinct from old.leave_type;
  if v_sensitive and
      (old.status not in ('بانتظار الموافقة','قيد موافقة المدير المباشر')
       or old.direct_manager_status is not null or old.dept_manager_status is not null
       or (not v_is_hr and v_hr_employee_id is distinct from old.employee_id)) then
    raise exception 'Leave details cannot change after review; submit a new request'
      using errcode='42501';
  end if;
  if new.status is distinct from old.status
     or new.direct_manager_status is distinct from old.direct_manager_status
     or new.dept_manager_status is distinct from old.dept_manager_status then
    if old.status='قيد موافقة المدير المباشر' then
      if v_actor is distinct from old.direct_manager_id then
        raise exception 'Only the assigned direct manager may decide this stage'
          using errcode='42501';
      end if;
      if new.direct_manager_status='مرفوض' and new.status='مرفوض' then
        null;
      elsif new.direct_manager_status='موافق' and old.dept_manager_id is not null
            and old.dept_manager_id <> old.direct_manager_id then
        if new.status<>'قيد موافقة مدير الإدارة' then
          raise exception 'Department manager must approve next' using errcode='42501';
        end if;
      elsif new.direct_manager_status='موافق' and
            (old.dept_manager_id is null or old.dept_manager_id=old.direct_manager_id)
            and new.status='موافق' then
        null;
      else
        raise exception 'Invalid direct-manager transition' using errcode='42501';
      end if;
    elsif old.status='قيد موافقة مدير الإدارة' then
      if v_actor is distinct from old.dept_manager_id then
        raise exception 'Only assigned department manager may decide this stage' using errcode='42501';
      end if;
      if old.direct_manager_id is not null and old.direct_manager_status<>'موافق' then
        raise exception 'Direct manager approval missing' using errcode='42501';
      end if;
      if not ((new.dept_manager_status='موافق' and new.status='موافق') or
              (new.dept_manager_status='مرفوض' and new.status='مرفوض')) then
        raise exception 'Invalid department-manager transition' using errcode='42501';
      end if;
    else
      raise exception 'Invalid leave state transition; missing approval chain'
        using errcode='42501';
    end if;
    if new.status in ('موافق','مرفوض') then new.approved_by:=v_actor::integer; end if;
  end if;
  return new;
end;
$$;

create or replace function public.wathiq_log_hr_leave_decision()
returns trigger language plpgsql security definer
set search_path=public,pg_temp as $$
begin
  if new.status is distinct from old.status
      and new.status in ('موافق','مرفوض','قيد موافقة مدير الإدارة') then
    insert into public.wathiq_finance_approval_audit(
      tenant_id,entity_type,entity_id,action,before_status,after_status,
      actor_employee_id,actor_auth_user_id,request_source
    ) values(new.tenant_id,'hr_leave',new.id,
      case when new.status='مرفوض' then 'reject' else 'approve-stage' end,
      old.status,new.status,
      public.wathiq_current_employee_id(new.tenant_id),auth.uid(),'hr-hierarchy');
  end if;
  return new;
end;
$$;

-- Exceptional fallback for employees without any mapped manager:
-- director approval only. A regular user cannot supply their own approver.
create or replace function public.wathiq_decide_unassigned_leave(
 p_leave_id integer,p_approve boolean,p_note text default null
) returns boolean language plpgsql security definer
set search_path=public,pg_temp as $$
declare v_tenant uuid;
 v_actor bigint;
 v_owner boolean;
 v_role text;
 v_leave public.hr_leaves%rowtype;
begin
 if auth.uid() is null or auth.jwt()->'app_metadata'->>'tenant_id' is null then
   raise exception 'Not authenticated' using errcode='42501';
 end if;
 v_tenant:=(auth.jwt()->'app_metadata'->>'tenant_id')::uuid;
 v_actor:=public.wathiq_current_employee_id(v_tenant);
 if v_actor is null then raise exception 'Invalid employee' using errcode='42501'; end if;
 select coalesce(is_tenant_owner,false),role into v_owner,v_role
  from public.employees where id=v_actor and tenant_id=v_tenant and is_active=true;
 if not(v_owner or coalesce(v_role,'')='مدير عام') then
   raise exception 'Only company director may decide unassigned leave'
     using errcode='42501';
 end if;
 select * into v_leave from public.hr_leaves
  where id=p_leave_id and tenant_id=v_tenant for update;
 if not found then raise exception 'Leave request not found'; end if;
 if v_leave.status<>'بانتظار الموافقة'
   or v_leave.direct_manager_id is not null
   or v_leave.dept_manager_id is not null then
   raise exception 'Only leaves without managers qualify for director fallback';
 end if;
 update public.hr_leaves
  set status=case when p_approve then 'موافق' else 'مرفوض' end,
      approved_by=v_actor::integer,
      notes=coalesce(nullif(trim(p_note),''),notes)
  where id=p_leave_id and tenant_id=v_tenant;
 return true;
end;
$$;
revoke execute on function public.wathiq_decide_unassigned_leave(
 integer,boolean,text) from public,anon;
grant execute on function public.wathiq_decide_unassigned_leave(
 integer,boolean,text) to authenticated;

drop trigger if exists wathiq_hr_leave_guard on public.hr_leaves;
create trigger wathiq_hr_leave_guard
before insert or update or delete on public.hr_leaves
for each row execute function public.wathiq_guard_hr_leave_change();
drop trigger if exists wathiq_hr_leave_audit on public.hr_leaves;
create trigger wathiq_hr_leave_audit
after update on public.hr_leaves
for each row execute function public.wathiq_log_hr_leave_decision();
drop trigger if exists wathiq_hr_employee_write_guard on public.hr_employees;
create trigger wathiq_hr_employee_write_guard
before insert or update or delete on public.hr_employees
for each row execute function public.wathiq_guard_hr_employee_write();
commit;
