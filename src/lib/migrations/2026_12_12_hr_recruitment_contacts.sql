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

commit;
