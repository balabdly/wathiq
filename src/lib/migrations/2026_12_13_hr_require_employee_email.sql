begin;

create function wathiq_hr_private.require_employee_email()
returns trigger language plpgsql set search_path = ''
as $$
begin
  -- Allow correction of other fields on older records until their email is supplied.
  if tg_op = 'UPDATE' and new.wathiq_login_email is not distinct from old.wathiq_login_email then
    return new;
  end if;
  new.wathiq_login_email := lower(btrim(new.wathiq_login_email));
  if new.wathiq_login_email is null
    or length(new.wathiq_login_email) > 254
    or new.wathiq_login_email !~ '^[^[:space:]@<>",;:?&#]+@[^[:space:]@<>",;:?&#]+\.[^[:space:]@<>",;:?&#]+$' then
    raise exception 'A valid employee login email is required' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger hr_employees_require_login_email
before insert or update of wathiq_login_email on public.hr_employees
for each row execute function wathiq_hr_private.require_employee_email();

commit;
