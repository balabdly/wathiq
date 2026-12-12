begin;

create or replace function public.wathiq_post_journal_entry(
  p_tenant uuid,
  p_number text,
  p_date date,
  p_description text,
  p_reference_type text,
  p_reference_id bigint,
  p_source text,
  p_lines jsonb
) returns bigint
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_id bigint;
  v_tenant public.finance_journal_entries.tenant_id%type;
  v_debit numeric;
  v_credit numeric;
  v_count integer;
  v_invalid integer;
begin
  if public.wathiq_current_employee_id(p_tenant) is null then
    raise insufficient_privilege using message = 'لا توجد صلاحية للترحيل لهذه الشركة';
  end if;
  if p_date is null or nullif(btrim(p_number), '') is null or p_lines is null
     or jsonb_typeof(p_lines) is distinct from 'array' then
    raise invalid_parameter_value using message = 'بيانات القيد غير صالحة';
  end if;

  v_tenant := p_tenant::text;

  if exists (
    select 1 from public.finance_fiscal_periods f
    where f.tenant_id::text = p_tenant::text and f.status = 'مقفلة'
      and f.year = extract(year from p_date) and f.month = extract(month from p_date)
  ) then
    raise invalid_parameter_value using message = 'الفترة المحاسبية مقفلة';
  end if;

  select count(*), sum(round(l.debit, 2)), sum(round(l.credit, 2)),
    count(*) filter (where a.id is null or l.debit is null or l.credit is null
      or l.debit::text in ('NaN', 'Infinity', '-Infinity')
      or l.credit::text in ('NaN', 'Infinity', '-Infinity')
      or l.debit < 0 or l.credit < 0
      or ((round(l.debit, 2) > 0) = (round(l.credit, 2) > 0)))
  into v_count, v_debit, v_credit, v_invalid
  from jsonb_to_recordset(p_lines) as l(account_id bigint, debit numeric, credit numeric)
  left join public.finance_accounts a on a.id = l.account_id and a.tenant_id::text = p_tenant::text
       and a.is_active is true and a.is_parent is false;

  if v_count < 2 or v_invalid > 0 or v_debit <> v_credit then
    raise invalid_parameter_value using message = 'القيد غير متوازن أو يحتوي على حسابات أو مبالغ غير صالحة';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_lines) as l(cost_center_id bigint)
    where l.cost_center_id is not null
  ) then
    if exists (
      select 1 from jsonb_to_recordset(p_lines) as l(cost_center_id bigint)
      where l.cost_center_id is not null and not exists (
        select 1 from public.finance_cost_centers c
        where c.id = l.cost_center_id and c.tenant_id::text = p_tenant::text
      )
    ) then
      raise invalid_parameter_value using message = 'مركز التكلفة لا يتبع الشركة';
    end if;
  end if;

  insert into public.finance_journal_entries (
    tenant_id, entry_number, entry_date, description, reference_type, reference_id,
    total_debit, total_credit, status, entry_source
  ) values (
    v_tenant, p_number, p_date, p_description, p_reference_type, p_reference_id,
    v_debit, v_credit, 'معتمد', p_source
  ) returning id into v_id;

  insert into public.finance_journal_lines (entry_id, account_id, debit, credit, description, cost_center_id)
  select v_id, l.account_id, round(l.debit, 2), round(l.credit, 2), l.description, l.cost_center_id
  from jsonb_to_recordset(p_lines) as l(
    account_id bigint, debit numeric, credit numeric, description text, cost_center_id bigint
  );

  return v_id;
end;
$function$;

revoke all on function public.wathiq_post_journal_entry(uuid, text, date, text, text, bigint, text, jsonb) from public, anon;
grant execute on function public.wathiq_post_journal_entry(uuid, text, date, text, text, bigint, text, jsonb) to authenticated;

commit;
