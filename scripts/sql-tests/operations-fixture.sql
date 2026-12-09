-- Add only the legacy modules used by operations to the disposable HR/finance fixture.
create table public.tenants(id uuid primary key);
create table public.projects(id bigint primary key, tenant_id uuid not null, wo_number text);
create table public.framework_contracts(id bigint primary key, tenant_id uuid not null);
create table public.project_extracts(id bigint generated always as identity primary key,
  project_id bigint not null, tenant_id uuid not null, status text not null);
alter table public.finance_invoices add column invoice_number text, add column extract_ref text,
  add column project_id bigint, add column subtotal numeric;
alter table public.finance_expenses add column expense_number text, add column project_id bigint;
