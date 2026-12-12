begin;

alter table public.hr_job_offers
  add column if not exists candidate_email text,
  add column if not exists candidate_phone text;

alter table public.hr_employees
  add column if not exists wathiq_login_email text,
  add column if not exists joining_method text;

-- Existing records can be completed later. Login stays tied to the existing account.
alter table public.hr_employees
  add constraint hr_employees_joining_method_check check (
    joining_method is null or joining_method in (
      'توظيف محلي مباشر', 'نقل خدمات', 'استقدام بتأشيرة عمل جديدة'
    )
  );

-- Offers include candidate contact details and proposed compensation.
alter table public.hr_job_offers enable row level security;
revoke all on public.hr_job_offers from public, anon;

create policy hr_job_offers_hr_access on public.hr_job_offers
as restrictive for all to authenticated
using (
  exists (
    select 1 from public.employees actor
    where actor.id = public.wathiq_current_employee_id(hr_job_offers.tenant_id)
      and actor.tenant_id = hr_job_offers.tenant_id
      and actor.is_active is true
      and (actor.role in ('مدير عام', 'مدير الموارد البشرية') or to_jsonb(actor.permissions) ? 'hr')
  )
);

commit;
