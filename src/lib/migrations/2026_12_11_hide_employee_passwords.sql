begin;

revoke select on public.employees from public, anon, authenticated;
revoke select (password) on public.employees from public, anon, authenticated;

do $migration$
declare
  readable_columns text;
begin
  select string_agg(format('%I', attname), ', ' order by attnum)
  into readable_columns
  from pg_attribute
  where attrelid = 'public.employees'::regclass
    and attnum > 0 and not attisdropped and attname <> 'password';

  execute format('grant select (%s) on public.employees to authenticated', readable_columns);
end
$migration$;

commit;
