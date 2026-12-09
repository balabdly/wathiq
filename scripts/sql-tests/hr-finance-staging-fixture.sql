-- Synthetic schema for CI only. NEVER execute on real Wathiq/Supabase data.
create role authenticated;
create role anon;
create role service_role;
create schema auth;
create or replace function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create or replace function auth.jwt() returns jsonb language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)
$$;
create table public.employees(
 id bigint primary key,tenant_id uuid not null,role text,is_tenant_owner boolean,
 is_active boolean,permissions jsonb,username text,password text,hr_employee_id integer,
 name text
);
create table public.hr_employees(
 id integer primary key,tenant_id uuid not null,employee_id integer,
 direct_manager integer,department text,basic_salary numeric,housing_allow numeric,
 transport_allow numeric,other_allow numeric,iban text,is_active boolean
);
create table public.hr_departments(
 id integer primary key,tenant_id uuid not null,name text,manager_id integer
);
create table public.hr_leaves(
 id integer primary key,tenant_id uuid,employee_id integer,leave_type text,
 start_date date,end_date date,days integer,status text,approved_by integer,notes text,
 direct_manager_id integer,direct_manager_status text,direct_manager_at timestamptz,
 dept_manager_id integer,dept_manager_status text,dept_manager_at timestamptz
);
create table public.hr_terminations(
 id bigint primary key,tenant_id uuid,employee_id bigint,hr_employee_id bigint,
 last_working_day date,status text
);
create table public.hr_payroll(
 id integer primary key,tenant_id uuid,run_id integer,status text
);
create table public.hr_payroll_runs(
 id integer primary key,tenant_id uuid,created_by integer,employee_count integer,
 status text,total_net numeric,approved_by integer,approved_at timestamptz,rejection_note text
);
create table public.hr_settlements(
 id bigint primary key,tenant_id uuid,status text,net_settlement numeric
);
create table public.hr_leave_compensations(
 id bigint primary key,tenant_id uuid,status text,total_amount numeric
);
create table public.finance_purchase_orders(
 id integer primary key,tenant_id text,status text,total_amount numeric
);
create table public.finance_vendor_invoices(
 id integer primary key,tenant_id text,status text,total_amount numeric
);
create table public.finance_expenses(
 id integer primary key,tenant_id text,status text,total_amount numeric
);
create table public.finance_invoices(
 id integer primary key,tenant_id text,status text,total_amount numeric
);
create table public.finance_treasury(
 id integer generated always as identity primary key,tenant_id uuid,status text,
 transaction_no text,transaction_date date,type text,amount numeric,description text,
 cash_account_id integer,payment_method text,reference_type text,reference_no text,
 party_name text,notes text
);
create table public.finance_journal_entries(
 id integer generated always as identity primary key,tenant_id text,status text,
 total_debit numeric,total_credit numeric,entry_number text,entry_date date,description text,
 reference_type text,reference_id integer,entry_source text,created_by text
);
create table public.finance_journal_lines(
 id integer generated always as identity primary key,entry_id integer,account_id integer,
 debit numeric,credit numeric,description text,cost_center_id integer
);
create table public.finance_invoice_items(
 id integer primary key,invoice_id integer
);
create table public.finance_vendor_invoice_items(
 id integer primary key,invoice_id integer
);
create table public.finance_purchase_order_items(
 id integer primary key,po_id integer
);
create table public.finance_credit_notes(
 id integer primary key,tenant_id text,status text
);
create table public.finance_debit_notes(
 id integer primary key,tenant_id text,status text
);
create table public.finance_purchase_returns(
 id integer primary key,tenant_id text,status text
);
create table public.finance_accounts(
 id integer primary key,tenant_id text,code text,name text,is_active boolean,is_parent boolean
);
create table public.finance_cash_accounts(
 id integer primary key,tenant_id text,name text,account_id integer,is_active boolean
);
create table public.finance_fiscal_periods(
 id integer primary key,tenant_id text,year integer,month integer,status text
);
create sequence public.ci_doc_number_seq start with 100;
create function public.next_doc_number(p_tenant_id text,p_doc_type text,p_prefix text)
returns text language sql as $$
 select p_prefix||'-CI-'||nextval('public.ci_doc_number_seq')::text
$$;
create function public.get_cash_account_balances(p_tenant_id text)
returns table(cash_account_id integer,ledger_balance numeric)
language sql as $$
 select id,case when id=1 then 2000::numeric else 0::numeric end
 from public.finance_cash_accounts where tenant_id=p_tenant_id
$$;
grant usage on schema public,auth to authenticated;
grant usage on schema public to anon;
grant select,insert,update,delete on all tables in schema public to authenticated;
grant usage,select on all sequences in schema public to authenticated;
-- RLS is added by the staging migration; no real company data is present.
