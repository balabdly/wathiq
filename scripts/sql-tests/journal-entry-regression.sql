-- Run on the disposable HR/finance fixture after the prerequisites and atomic journal migration.
begin;
insert into public.employees(id, tenant_id, role, is_active, permissions)
values (901, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'مدير المالية', true, '["finance"]');

insert into public.finance_accounts(id, tenant_id, code, name, is_active, is_parent) values
  (11, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '1111', 'النقد', true, false),
  (12, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '4110', 'الإيراد', true, false);
insert into public.finance_fiscal_periods(id, tenant_id, year, month, status)
values (1, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 2026, 11, 'مقفلة');

alter table public.finance_journal_lines add constraint synthetic_insert_failure
check (description is distinct from 'fixture: reject line');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'dddddddd-dddd-dddd-dddd-dddddddddddd', true);
select set_config('request.jwt.claims', '{"app_metadata":{"tenant_id":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","employee_id":901}}', true);

do $test$
declare
  company constant uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  lines constant jsonb := '[{"account_id":11,"debit":100,"credit":0},{"account_id":12,"debit":0,"credit":100}]';
  journal_id bigint;
begin
  journal_id := public.wathiq_post_journal_entry(company, 'JE-FIXTURE-1', date '2026-12-11', 'اختبار', 'يدوي', null, 'آلي', lines);
  if (select count(*) from public.finance_journal_lines where entry_id = journal_id) <> 2 then
    raise exception 'Expected two posted lines';
  end if;

  begin
    perform public.wathiq_post_journal_entry(company, 'JE-FIXTURE-2', date '2026-11-01', 'اختبار', 'يدوي', null, 'آلي', lines);
    raise exception 'Expected a closed period rejection';
  exception when invalid_parameter_value then null;
  end;

  begin
    perform public.wathiq_post_journal_entry(company, 'JE-FIXTURE-3', date '2026-12-11', 'اختبار', 'يدوي', null, 'آلي',
      jsonb_set(lines, '{1,description}', '"fixture: reject line"'));
    raise exception 'Expected a line write failure';
  exception when check_violation then null;
  end;
  if exists (select 1 from public.finance_journal_entries where entry_number = 'JE-FIXTURE-3') then
    raise exception 'The journal header survived a failed line insertion';
  end if;
end
$test$;
rollback;
