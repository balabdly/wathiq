begin;

create function public.wathiq_reserve_login_attempt(p_account text, p_ip text)
returns table(account_window timestamptz, ip_window timestamptz, retry_after integer)
language plpgsql set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_key text;
  v_attempts integer;
  v_window timestamptz;
begin
  retry_after := 0;
  foreach v_key in array array[p_account, p_ip] loop
    insert into public.wathiq_login_limits as limits(key_hash, attempts, expires_at)
    values (v_key, 1, v_now + interval '15 minutes')
    on conflict (key_hash) do update
    set attempts = case when limits.expires_at <= v_now then 1 else limits.attempts + 1 end,
        expires_at = case when limits.expires_at <= v_now then excluded.expires_at else limits.expires_at end
    returning attempts, expires_at into v_attempts, v_window;
    if v_key = p_account then account_window := v_window;
    else ip_window := v_window;
    end if;
    if v_attempts > (case when v_key = p_account then 5 else 30 end) then
      retry_after := greatest(retry_after, ceil(extract(epoch from v_window - v_now))::integer);
    end if;
  end loop;
  if retry_after > 0 then
    update public.wathiq_login_limits set attempts = attempts - 1
    where key_hash in (p_account, p_ip);
  end if;
  return next;
end;
$$;

create function public.wathiq_release_login_attempt(
  p_account text, p_ip text, p_account_window timestamptz, p_ip_window timestamptz
)
returns void
language plpgsql set search_path = ''
as $$
begin
  -- Match each window and acquire locks in the same order as reservation.
  update public.wathiq_login_limits set attempts = greatest(attempts - 1, 0)
  where key_hash = p_account and expires_at = p_account_window;
  update public.wathiq_login_limits set attempts = greatest(attempts - 1, 0)
  where key_hash = p_ip and expires_at = p_ip_window;
end;
$$;

revoke all on function public.wathiq_reserve_login_attempt(text, text),
  public.wathiq_release_login_attempt(text, text, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.wathiq_reserve_login_attempt(text, text),
  public.wathiq_release_login_attempt(text, text, timestamptz, timestamptz)
  to service_role;

commit;
