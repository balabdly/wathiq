-- Disposable database only. Run after the HR/finance fixture and approval migrations.
begin;
alter table public.finance_vendor_invoices add column invoice_number text,
  add column invoice_date date, add column vendor_name text, add column warehouse_id bigint,
  add column delivery_to text;
alter table public.finance_vendor_invoice_items add column description text,
  add column quantity numeric, add column unit text;
create table public.warehouses (id bigint primary key, tenant_id uuid, branch_id bigint, name text);
create table public.materials (id bigint generated always as identity, tenant_id uuid, branch_id bigint,
  warehouse_id bigint, catalog_no text, name text, unit text, qty numeric, reorder numeric, source text);
create table public.stock_ledger (tenant_id uuid, branch_id bigint, txn_number text,
  type text, movement_category text, mat_name text, unit text, qty numeric,
  qty_before numeric, qty_after numeric, wh_name text, vendor_name text, doc_code text, dispatch_note text,
  constraint stock_ledger_movement_category_check check (movement_category in (
    'استلام_عهدة', 'صرف_عهدة', 'ارجاع_عميل', 'استلام_مقايسة', 'استلام_عام',
    'صرف_عام', 'ارجاع_مستودع', 'تحويل', 'تسوية', 'مرتجع_موقع'
  )));
create function public.generate_txn_number(kind text) returns text
language sql as $$ select 'FIXTURE-' || kind $$;
grant select, insert, update on public.warehouses, public.materials, public.stock_ledger to authenticated;

insert into public.employees(id,tenant_id,role,is_active,permissions) values
  (901,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','مدير المالية',true,'["finance"]');
insert into public.finance_accounts(id,tenant_id,code,name,is_active,is_parent) values
  (11,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','1131','المخزون',true,false),
  (12,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','2111','الموردون',true,false);
insert into public.warehouses values (1,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',1,'المخزن');
insert into public.finance_vendor_invoices (id,tenant_id,status,total_amount,invoice_number,invoice_date,vendor_name,warehouse_id,delivery_to)
values
  (100,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','مسودة',100,'VINV-100','2026-12-11','المورد',1,'مستودع'),
  (101,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','مسودة',100,'VINV-101','2026-11-11','المورد',1,'مستودع'),
  (102,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','مسودة',100,'VINV-102','2026-12-11','المورد',1,'مستودع');
insert into public.finance_vendor_invoice_items(id,invoice_id,description,quantity,unit)
values (100,100,'المادة',2,'وحدة'), (101,101,'المادة',3,'وحدة'),
  (102,102,'المادة',4,'وحدة'), (103,102,'بند غير صالح',0,'وحدة');
insert into public.finance_fiscal_periods(id,tenant_id,year,month,status)
values (1,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',2026,11,'مقفلة');

set local role authenticated;
select set_config('request.jwt.claim.sub','dddddddd-dddd-dddd-dddd-dddddddddddd',true);
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","employee_id":901}}',true);

do $test$
declare
  company constant uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  lines constant jsonb := '[{"account_id":11,"debit":100,"credit":0},{"account_id":12,"debit":0,"credit":100}]';
  journal_id bigint;
begin
  journal_id := public.wathiq_approve_vendor_invoice(company,100,'JE-VINV-100',lines);
  if (select status from public.finance_vendor_invoices where id=100) is distinct from 'معتمدة'
     or (select count(*) from public.finance_journal_lines where entry_id=journal_id) <> 2
     or (select sum(qty) from public.materials) is distinct from 2::numeric
     or (select count(*) from public.stock_ledger where doc_code='VINV-100') <> 1 then
    raise exception 'Invoice, journal and receipt did not post together';
  end if;
  begin
    perform public.wathiq_approve_vendor_invoice(company,100,'JE-VINV-RETRY',lines);
    raise exception 'Expected duplicate approval rejection';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.wathiq_approve_vendor_invoice(company,101,'JE-VINV-101',lines);
    raise exception 'Expected rejection during journal posting';
  exception when invalid_parameter_value then null;
  end;
  if (select status from public.finance_vendor_invoices where id=101) is distinct from 'مسودة'
     or (select sum(qty) from public.materials) is distinct from 2::numeric
     or exists (select 1 from public.stock_ledger where doc_code='VINV-101')
     or exists (select 1 from public.finance_journal_entries where entry_number='JE-VINV-101') then
    raise exception 'Failed approval did not roll back completely';
  end if;
  begin
    perform public.wathiq_approve_vendor_invoice(company,102,'JE-VINV-102',lines);
    raise exception 'Expected rejection during receipt posting';
  exception when invalid_parameter_value then null;
  end;
  if (select status from public.finance_vendor_invoices where id=102) is distinct from 'مسودة'
     or (select sum(qty) from public.materials) is distinct from 2::numeric
     or exists (select 1 from public.stock_ledger where doc_code='VINV-102') then
    raise exception 'Failed receipt did not roll back its first item';
  end if;
end
$test$;
rollback;
