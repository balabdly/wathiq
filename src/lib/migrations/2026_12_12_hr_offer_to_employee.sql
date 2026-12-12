begin;

alter table public.hr_employees add column if not exists source_offer_id bigint;
alter table public.hr_job_offers
  add constraint hr_job_offers_tenant_id_offer_key unique (tenant_id, id);
alter table public.hr_employees
  add constraint hr_employees_source_offer_fk foreign key (tenant_id, source_offer_id)
    references public.hr_job_offers (tenant_id, id);
create unique index if not exists hr_employees_source_offer_unique
  on public.hr_employees (tenant_id, source_offer_id) where source_offer_id is not null;

create or replace function public.wathiq_check_hire_source_offer()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if tg_op = 'UPDATE' then
    if old.source_offer_id is not null and (
      old.source_offer_id is distinct from new.source_offer_id or old.tenant_id is distinct from new.tenant_id
    ) then
      raise exception 'ارتباط العرض بملف الموظف محفوظ في سجل التعيين' using errcode = '23514';
    end if;
  end if;
  if new.source_offer_id is null then
    return new;
  end if;
  if not exists (
    select 1
    from public.hr_job_offers offer
    where offer.id = new.source_offer_id
      and offer.tenant_id = new.tenant_id
      and offer.status = 'مقبول'
      and offer.hr_employee_id is null
    for share
  ) then
    raise exception 'يلزم عرض مقبول لمرشح غير مرتبط بموظف في الشركة نفسها'
      using errcode = '23514';
  end if;
  return new;
end;
$function$;

create trigger hr_employees_check_hire_offer
before insert or update of tenant_id, source_offer_id on public.hr_employees
for each row execute function public.wathiq_check_hire_source_offer();

commit;
