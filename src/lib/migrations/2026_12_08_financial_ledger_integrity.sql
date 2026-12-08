-- STAGING ONLY, AFTER approval_core.sql and BEFORE full launch.
-- Defense in depth for journal lines, invoice lines, chart of accounts,
-- balances and fiscal periods. Must be verified against staging UAT.
begin;

-- Only an authorized finance approver can modify critical master data.
create or replace function public.wathiq_guard_finance_master_data()
returns trigger language plpgsql security invoker
set search_path=public,pg_temp as $$
declare v_tenant text;
begin
 if current_user in ('postgres','service_role','supabase_admin') then
   if tg_op='DELETE' then return old; end if;
   return new;
 end if;
 if current_user <> 'authenticated' then
   raise exception 'Authenticated finance approval required' using errcode='42501';
 end if;
 if tg_op='DELETE' then v_tenant:=old.tenant_id::text;
 else v_tenant:=new.tenant_id::text; end if;
 if not public.wathiq_is_finance_approver(v_tenant::uuid,'journal',0) then
   raise exception 'Only financial director or scoped delegate may edit ledger configuration'
     using errcode='42501';
 end if;
 if tg_op='UPDATE' and (new.id is distinct from old.id
     or new.tenant_id is distinct from old.tenant_id) then
   raise exception 'Finance master identifiers are immutable' using errcode='42501';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end;
$$;

-- Do not permit even a same-tenant user to rewrite approved journal lines.
create or replace function public.wathiq_guard_journal_lines()
returns trigger language plpgsql security invoker
set search_path=public,pg_temp as $$
declare v_tenant text;
 v_status text;
 v_old_entry integer;
 v_new_entry integer;
begin
 if current_user in ('postgres','service_role','supabase_admin') then
   if tg_op='DELETE' then return old; end if;
   return new;
 end if;
 if current_user <> 'authenticated' then
   raise exception 'Unauthorized journal line write' using errcode='42501';
 end if;
 if tg_op <> 'INSERT' then v_old_entry:=old.entry_id; end if;
 if tg_op <> 'DELETE' then v_new_entry:=new.entry_id; end if;
 if tg_op='UPDATE' and v_old_entry is distinct from v_new_entry then
   raise exception 'Journal lines cannot be moved between entries' using errcode='42501';
 end if;
 select tenant_id,status into v_tenant,v_status
   from public.finance_journal_entries
   where id=coalesce(v_old_entry,v_new_entry) for update;
 if v_tenant is null then raise exception 'Unknown journal header' using errcode='42501'; end if;
 if not public.wathiq_is_finance_approver(v_tenant::uuid,'journal',0) then
   raise exception 'Only authorized finance editors may alter journal lines'
     using errcode='42501';
 end if;
 if v_status <> 'مسودة' then
   raise exception 'Journal lines are locked after submission for approval'
     using errcode='42501';
 end if;
 if tg_op='DELETE' then return old; end if;
 if new.debit is null or new.credit is null or new.debit<0 or new.credit<0
     or (new.debit>0 and new.credit>0)
     or (new.debit=0 and new.credit=0) then
   raise exception 'Invalid debit/credit journal line' using errcode='23514';
 end if;
 if not exists(select 1 from public.finance_accounts a
    where a.id=new.account_id and a.tenant_id=v_tenant
      and a.is_active=true and coalesce(a.is_parent,false)=false) then
   raise exception 'Journal line must use an active leaf account'
      using errcode='23514';
 end if;
 return new;
end;
$$;

-- Guard child invoice/PO lines: bypassing the header status must not allow
-- rewriting a previously approved financial document.
create or replace function public.wathiq_guard_finance_document_items()
returns trigger language plpgsql security invoker
set search_path=public,pg_temp as $$
declare v_parent_table text;
 v_parent_column text;
 v_parent_id integer;
 v_status text;
 v_tenant text;
begin
 if current_user in ('postgres','service_role','supabase_admin') then
   if tg_op='DELETE' then return old; end if;
   return new;
 end if;
 if current_user <> 'authenticated' then
   raise exception 'Unauthorized document line change' using errcode='42501';
 end if;
 v_parent_table:=tg_argv[0];
 v_parent_column:=tg_argv[1];
 if v_parent_table not in (
  'finance_invoices','finance_vendor_invoices','finance_purchase_orders'
 ) or v_parent_column not in ('invoice_id','po_id') then
   raise exception 'Invalid financial line trigger configuration' using errcode='42501';
 end if;
 if tg_op='DELETE' then
   v_parent_id:=(to_jsonb(old)->>v_parent_column)::integer;
 else
   v_parent_id:=(to_jsonb(new)->>v_parent_column)::integer;
 end if;
 if tg_op='UPDATE' and
   (to_jsonb(new)->>v_parent_column) is distinct from (to_jsonb(old)->>v_parent_column) then
   raise exception 'Document items may not change parent' using errcode='42501';
 end if;
 execute format('select tenant_id,status from public.%I where id=$1 for update',v_parent_table)
   into v_tenant,v_status using v_parent_id;
 if v_tenant is null then raise exception 'Unknown document parent' using errcode='42501'; end if;
 if not public.wathiq_is_finance_approver(v_tenant::uuid,
   case when v_parent_table='finance_purchase_orders' then 'purchase_order'
        when v_parent_table='finance_vendor_invoices' then 'vendor_invoice'
        else 'invoice' end,0) then
   -- Ordinary users can edit drafts within their tenant, subject to RLS.
   if not public.wathiq_tenant_match(v_tenant) then
     raise exception 'Cross-tenant document change' using errcode='42501';
   end if;
 end if;
 if v_status <> 'مسودة' then
   raise exception 'Document items are immutable after Finance submission'
     using errcode='42501';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end;
$$;

-- Critical master data (chart, bank accounts, fiscal periods) not editable
-- directly by an ordinary authenticated user even if RLS matches tenant.
do $$
declare t text;
begin
 foreach t in array array['finance_accounts','finance_cash_accounts','finance_fiscal_periods'] loop
   execute format('drop trigger if exists wathiq_finance_master_guard on public.%I',t);
   execute format(
     'create trigger wathiq_finance_master_guard before insert or update or delete on public.%I for each row execute function public.wathiq_guard_finance_master_data()',t
   );
 end loop;
end $$;

drop trigger if exists wathiq_journal_line_guard on public.finance_journal_lines;
create trigger wathiq_journal_line_guard
before insert or update or delete on public.finance_journal_lines
for each row execute function public.wathiq_guard_journal_lines();

drop trigger if exists wathiq_invoice_item_guard on public.finance_invoice_items;
create trigger wathiq_invoice_item_guard
before insert or update or delete on public.finance_invoice_items
for each row execute function public.wathiq_guard_finance_document_items(
  'finance_invoices','invoice_id');

drop trigger if exists wathiq_vendor_item_guard on public.finance_vendor_invoice_items;
create trigger wathiq_vendor_item_guard
before insert or update or delete on public.finance_vendor_invoice_items
for each row execute function public.wathiq_guard_finance_document_items(
  'finance_vendor_invoices','invoice_id');

drop trigger if exists wathiq_po_item_guard on public.finance_purchase_order_items;
create trigger wathiq_po_item_guard
before insert or update or delete on public.finance_purchase_order_items
for each row execute function public.wathiq_guard_finance_document_items(
  'finance_purchase_orders','po_id');
commit;
