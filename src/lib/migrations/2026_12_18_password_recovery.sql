begin;

create function public.wathiq_complete_password_recovery(
  p_employee bigint, p_hr_employee integer, p_expected text, p_email text, p_password text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Lock the HR identity until the credential change commits.
  perform 1 from public.hr_employees h
  where h.id = p_hr_employee and h.is_active and h.wathiq_login_email = p_email
  for share;
  if not found then return false; end if;

  update public.employees e
  set password = p_password
  from public.hr_employees h
  where e.id = p_employee and e.is_active and e.password = p_expected
    and h.id = p_hr_employee and h.tenant_id = e.tenant_id
    and (h.employee_id = e.id or (h.employee_id is null and e.hr_employee_id = h.id));
  if not found then return false; end if;

  -- Login will provision a fresh internal Auth password after checking the new credential.
  update auth.users
  set encrypted_password = null, updated_at = clock_timestamp()
  where email = p_employee::text || '@wathiq.internal';

  delete from auth.sessions s
  using auth.users u
  where s.user_id = u.id and u.email = p_employee::text || '@wathiq.internal';

  return true;
end;
$$;

revoke all on function public.wathiq_complete_password_recovery(bigint, integer, text, text, text)
  from public, anon, authenticated;
grant execute on function public.wathiq_complete_password_recovery(bigint, integer, text, text, text)
  to service_role;

commit;
