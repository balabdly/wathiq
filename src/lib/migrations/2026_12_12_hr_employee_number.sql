begin;

-- Serialize the initial import of issued numbers with existing employee writes.
lock table public.hr_employees in share row exclusive mode;

create schema if not exists wathiq_hr_private;
revoke all on schema wathiq_hr_private from public, anon, authenticated;

create table wathiq_hr_private.employee_number_counters (
  tenant_id uuid primary key,
  last_number numeric not null check (last_number >= 0 and last_number = trunc(last_number))
);

-- Preserve reservations even when an old record no longer exists.
create table wathiq_hr_private.issued_employee_numbers (
  tenant_id uuid not null,
  employee_number text not null,
  primary key (tenant_id, employee_number)
);

insert into wathiq_hr_private.issued_employee_numbers (tenant_id, employee_number)
select tenant_id, employee_number
from public.hr_employees
where nullif(btrim(employee_number), '') is not null;

insert into wathiq_hr_private.employee_number_counters (tenant_id, last_number)
select tenant_id, max(case when btrim(employee_number) ~ '^[0-9]+$'
  then btrim(employee_number)::numeric else 0 end)
from public.hr_employees
group by tenant_id;

create function public.wathiq_assign_employee_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  issued_number numeric;
begin
  if tg_op = 'UPDATE' then
    if old.tenant_id is distinct from new.tenant_id then
      raise exception 'لا يمكن تغيير شركة ملف الموظف' using errcode = '23514';
    end if;
    if nullif(btrim(old.employee_number), '') is not null then
      if new.employee_number is distinct from old.employee_number then
        raise exception 'الرقم الوظيفي ثابت بعد إصداره' using errcode = '23514';
      end if;
      return new;
    end if;
  end if;

  new.employee_number := nullif(btrim(new.employee_number), '');
  if new.employee_number is null then
    insert into wathiq_hr_private.employee_number_counters as counter (tenant_id, last_number)
    values (new.tenant_id, 1)
    on conflict (tenant_id) do update set last_number = counter.last_number + 1
    returning last_number into issued_number;

    new.employee_number := lpad(issued_number::text, greatest(4, length(issued_number::text)), '0');
  elsif new.employee_number ~ '^[0-9]+$' then
    -- Keep inserts from the previous application version compatible during rollout.
    insert into wathiq_hr_private.employee_number_counters as counter (tenant_id, last_number)
    values (new.tenant_id, new.employee_number::numeric)
    on conflict (tenant_id) do update set last_number = greatest(counter.last_number, excluded.last_number);
  end if;

  insert into wathiq_hr_private.issued_employee_numbers (tenant_id, employee_number)
  values (new.tenant_id, new.employee_number);
  return new;
end;
$function$;

revoke all on function public.wathiq_assign_employee_number() from public, anon, authenticated;

create trigger hr_employees_assign_employee_number
before insert or update of tenant_id, employee_number on public.hr_employees
for each row execute function public.wathiq_assign_employee_number();

update public.hr_employees
set employee_number = null
where nullif(btrim(employee_number), '') is null;

alter table public.hr_employees
  alter column employee_number set not null,
  add constraint hr_employees_employee_number_not_blank check (btrim(employee_number) <> '');

commit;
