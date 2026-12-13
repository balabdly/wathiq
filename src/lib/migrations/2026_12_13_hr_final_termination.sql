begin;

create unique index hr_settlements_one_per_termination
  on public.hr_settlements (tenant_id, termination_id)
  where termination_id is not null;

create function wathiq_hr_private.finalize_termination()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  actor bigint;
  employee public.hr_employees;
  login_id bigint;
  linked_accounts integer;
begin
  if tg_op = 'UPDATE' and old.status = 'نهائي' then
    if (new.tenant_id, new.hr_employee_id, new.employee_id, new.status)
       is distinct from (old.tenant_id, old.hr_employee_id, old.employee_id, old.status) then
      raise exception 'A finalized termination cannot be reassigned or reopened' using errcode = '23514';
    end if;
    return new;
  end if;
  if new.status is distinct from 'نهائي' then return new; end if;

  actor := public.wathiq_current_employee_id(new.tenant_id);
  if not exists (select 1 from public.employees a where a.id = actor
      and a.tenant_id = new.tenant_id and a.role in ('مدير عام', 'مدير الموارد البشرية')) then
    raise exception 'Only an authorized HR manager can finalize a termination' using errcode = '42501';
  end if;
  if new.last_working_day is null or new.last_working_day > (now() at time zone 'Asia/Riyadh')::date then
    raise exception 'A termination can be finalized on or after the last working day' using errcode = '23514';
  end if;

  select * into employee from public.hr_employees
    where id = new.hr_employee_id and tenant_id = new.tenant_id for update;
  if not found then raise exception 'Employee does not belong to this company' using errcode = '42501'; end if;
  if exists (select 1 from public.hr_terminations t where t.tenant_id = new.tenant_id
      and t.hr_employee_id = new.hr_employee_id and t.status = 'نهائي' and t.id is distinct from new.id)
    and employee.is_active is not true then
    raise exception 'Employee already has a finalized termination' using errcode = '23505';
  end if;

  login_id := employee.employee_id;
  if login_id is null then
    select count(*), min(id) into linked_accounts, login_id from public.employees
      where tenant_id = new.tenant_id and hr_employee_id = employee.id;
    if linked_accounts > 1 then
      raise exception 'Employee has more than one linked login' using errcode = '23514';
    end if;
  end if;

  if login_id is not null then
    update public.employees
      set is_active = false
      where id = login_id and tenant_id = new.tenant_id and id <> actor
        and coalesce(role, '') <> 'مدير عام' and is_tenant_owner is not true;
    if not found then
      raise exception 'The linked login is protected or unavailable' using errcode = '42501';
    end if;
  end if;
  new.employee_id := login_id;
  update public.hr_employees set is_active = false where id = employee.id and tenant_id = new.tenant_id;
  return new;
end;
$$;

revoke all on function wathiq_hr_private.finalize_termination() from public, anon, authenticated;

create trigger hr_terminations_finalize
before insert or update on public.hr_terminations
for each row execute function wathiq_hr_private.finalize_termination();

commit;
