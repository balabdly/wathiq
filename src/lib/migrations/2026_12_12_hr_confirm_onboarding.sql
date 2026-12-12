begin;

alter table public.hr_employees
  add column if not exists expected_start_date date,
  add column if not exists onboarding_confirmed_at timestamptz,
  add column if not exists onboarding_confirmed_by bigint,
  add constraint hr_employees_pending_start_check check (
    expected_start_date is null or onboarding_confirmed_at is not null
    or (is_active is false and hire_date is null)
  );

create function public.wathiq_guard_employee_start()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actor_id bigint;
begin
  if tg_op = 'INSERT' then
    if new.onboarding_confirmed_at is not null or new.onboarding_confirmed_by is not null then
      raise exception 'سجّل المباشرة بعد إنشاء ملف الموظف' using errcode = '23514';
    end if;
    return new;
  end if;

  if new.onboarding_confirmed_at is distinct from old.onboarding_confirmed_at
     or new.onboarding_confirmed_by is distinct from old.onboarding_confirmed_by then
    raise exception 'توثّق قاعدة البيانات المباشرة عبر إجراء الاعتماد' using errcode = '23514';
  end if;

  if old.expected_start_date is not null and old.onboarding_confirmed_at is null then
    if new.expected_start_date is null then
      raise exception 'حدد موعد المباشرة المتوقع' using errcode = '23514';
    end if;

    if new.hire_date is not null or new.is_active is true then
      if new.hire_date is null or new.is_active is distinct from true
         or new.hire_date > (now() at time zone 'Asia/Riyadh')::date then
        raise exception 'أدخل تاريخ مباشرة فعليًا غير مستقبلي' using errcode = '23514';
      end if;
      actor_id := public.wathiq_current_employee_id(new.tenant_id);
      if not exists (
        select 1 from public.employees actor
        where actor.id = actor_id and actor.tenant_id = new.tenant_id and actor.is_active is true
          and (actor.role in ('مدير عام', 'مدير الموارد البشرية') or to_jsonb(actor.permissions) ? 'hr')
      ) then
        raise insufficient_privilege using message = 'اعتماد المباشرة من صلاحيات الموارد البشرية';
      end if;
      new.onboarding_confirmed_at := now();
      new.onboarding_confirmed_by := actor_id;
    end if;
  end if;
  return new;
end;
$function$;

revoke all on function public.wathiq_guard_employee_start() from public, anon, authenticated;

create trigger hr_employees_guard_start
before insert or update of expected_start_date, hire_date, is_active, onboarding_confirmed_at, onboarding_confirmed_by
on public.hr_employees for each row execute function public.wathiq_guard_employee_start();

commit;
