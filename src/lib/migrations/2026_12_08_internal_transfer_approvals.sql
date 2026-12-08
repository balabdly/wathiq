-- Staging-only transfer approval and atomic execution.
-- Run after finance_approval_core.sql, then enable old-table guards.
-- No transfer can be posted by saving a form; approval requires signed JWT
-- authority, available balance, open accounting period and one DB transaction.
begin;
create table if not exists public.wathiq_internal_transfer_requests (
 id bigint generated always as identity primary key,
 tenant_id uuid not null,
 from_cash_account_id integer not null,
 to_cash_account_id integer not null,
 transfer_date date not null,
 amount numeric(18,2) not null check(amount>0),
 description text not null check(length(trim(description))>0),
 notes text,
 status text not null default 'بانتظار اعتماد المالية'
   check(status in ('بانتظار اعتماد المالية','مرفوض','منفذ')),
 created_by_employee_id bigint not null,
 approved_by_employee_id bigint,
 approved_at timestamptz,
 reference_no text,
 journal_entry_id integer,
 from_treasury_id integer,
 to_treasury_id integer,
 rejection_reason text,
 created_at timestamptz not null default now(),
 constraint wathiq_transfer_different_accounts
   check(from_cash_account_id <> to_cash_account_id)
);
create index if not exists wathiq_pending_internal_transfers
 on public.wathiq_internal_transfer_requests(tenant_id,status,created_at desc);
alter table public.wathiq_internal_transfer_requests enable row level security;
revoke all on public.wathiq_internal_transfer_requests from public,anon,authenticated;
grant select on public.wathiq_internal_transfer_requests to authenticated;
drop policy if exists wathiq_internal_transfer_read on public.wathiq_internal_transfer_requests;
create policy wathiq_internal_transfer_read
 on public.wathiq_internal_transfer_requests for select to authenticated
 using (public.wathiq_tenant_match(tenant_id::text));

create or replace function public.wathiq_request_internal_transfer(
 p_from_cash_id integer,p_to_cash_id integer,p_date date,p_amount numeric,
 p_description text,p_notes text default null
) returns bigint language plpgsql security definer
set search_path=public,pg_temp as $$
declare v_tenant uuid;
 v_actor bigint;
 v_id bigint;
begin
 if auth.uid() is null or auth.jwt()->'app_metadata'->>'tenant_id' is null then
   raise exception 'Not authenticated' using errcode='42501';
 end if;
 v_tenant:=(auth.jwt()->'app_metadata'->>'tenant_id')::uuid;
 v_actor:=public.wathiq_current_employee_id(v_tenant);
 if v_actor is null then raise exception 'Inactive or invalid employee' using errcode='42501'; end if;
 if p_amount is null or p_amount<=0 or p_amount>1000000000
   or p_amount<>round(p_amount,2) or p_date is null
   or nullif(trim(coalesce(p_description,'')),'') is null
   or p_from_cash_id is null or p_to_cash_id is null
   or p_from_cash_id=p_to_cash_id then
   raise exception 'Invalid transfer input';
 end if;
 if (select count(*) from public.finance_cash_accounts c
     where c.id in(p_from_cash_id,p_to_cash_id)
       and c.tenant_id=v_tenant::text and c.is_active=true
       and c.account_id is not null)<>2 then
   raise exception 'Both accounts must be active, linked to the ledger and in the same company';
 end if;
 insert into public.wathiq_internal_transfer_requests
  (tenant_id,from_cash_account_id,to_cash_account_id,transfer_date,
   amount,description,notes,created_by_employee_id)
 values (v_tenant,p_from_cash_id,p_to_cash_id,p_date,
   p_amount,trim(p_description),nullif(trim(coalesce(p_notes,'')),''),v_actor)
 returning id into v_id;
 insert into public.wathiq_finance_approval_audit
  (tenant_id,entity_type,entity_id,action,after_status,
   amount,actor_employee_id,actor_auth_user_id,request_source)
 values(v_tenant,'treasury_transfer',v_id,'submit','بانتظار اعتماد المالية',
   p_amount,v_actor,auth.uid(),'rpc');
 return v_id;
end;
$$;

create or replace function public.wathiq_execute_internal_transfer(p_id bigint)
returns text language plpgsql security definer
set search_path=public,pg_temp as $$
declare v_req public.wathiq_internal_transfer_requests%rowtype;
 v_actor bigint;
 v_from_account integer;
 v_to_account integer;
 v_from_name text;
 v_to_name text;
 v_transfer_no text;
 v_journal_no text;
 v_journal_id integer;
 v_out integer;
 v_in integer;
 v_balance numeric;
begin
 select * into v_req from public.wathiq_internal_transfer_requests
   where id=p_id for update;
 if not found then raise exception 'Transfer request not found'; end if;
 v_actor:=public.wathiq_current_employee_id(v_req.tenant_id);
 if not public.wathiq_is_finance_approver(v_req.tenant_id,'treasury_transfer',v_req.amount) then
   raise exception 'Treasury transfer approval requires CFO, director, or valid scoped delegate'
    using errcode='42501';
 end if;
 if v_req.status<>'بانتظار اعتماد المالية' then
   raise exception 'This transfer request has already been processed';
 end if;
 if v_req.transfer_date > current_date + 366 then
   raise exception 'Transfer date too far in future';
 end if;
 if exists(select 1 from public.finance_fiscal_periods
    where tenant_id=v_req.tenant_id::text
      and year=extract(year from v_req.transfer_date)::int
      and month=extract(month from v_req.transfer_date)::int
      and status='مقفلة') then
   raise exception 'Accounting period is closed';
 end if;
 select c.account_id,c.name into v_from_account,v_from_name
 from public.finance_cash_accounts c
 where c.id=v_req.from_cash_account_id and c.tenant_id=v_req.tenant_id::text
   and c.is_active=true for update;
 if v_from_account is null then raise exception 'Invalid source account'; end if;
 select c.account_id,c.name into v_to_account,v_to_name
 from public.finance_cash_accounts c
 where c.id=v_req.to_cash_account_id and c.tenant_id=v_req.tenant_id::text
   and c.is_active=true for update;
 if v_to_account is null or v_to_account=v_from_account then
   raise exception 'Invalid destination ledger account';
 end if;
 if not exists(select 1 from public.finance_accounts
   where id=v_from_account and tenant_id=v_req.tenant_id::text
     and is_active=true and coalesce(is_parent,false)=false)
 or not exists(select 1 from public.finance_accounts
   where id=v_to_account and tenant_id=v_req.tenant_id::text
     and is_active=true and coalesce(is_parent,false)=false) then
   raise exception 'Transfer ledger accounts must be active posting accounts';
 end if;
 select b.ledger_balance into v_balance
  from public.get_cash_account_balances(v_req.tenant_id::text) b
  where b.cash_account_id=v_req.from_cash_account_id;
 if v_balance is null or v_balance < v_req.amount then
   raise exception 'Insufficient confirmed account balance to execute transfer';
 end if;
 v_transfer_no:=public.next_doc_number(v_req.tenant_id::text,'TRF','TRF');
 v_journal_no:=public.next_doc_number(v_req.tenant_id::text,'JE','JE');
 if v_transfer_no is null or v_journal_no is null then
   raise exception 'Unable to generate unique document references';
 end if;

 insert into public.finance_treasury
  (tenant_id,transaction_no,transaction_date,type,amount,description,
    cash_account_id,payment_method,reference_type,reference_no,
    party_name,status,notes)
 values
  (v_req.tenant_id,v_transfer_no||'-OUT',v_req.transfer_date,'صرف',v_req.amount,
   'تحويل إلى '||v_to_name||' — '||v_req.description,
   v_req.from_cash_account_id,'تحويل داخلي','تحويل',v_transfer_no,
   v_to_name,'معتمد',v_req.notes) returning id into v_out;
 insert into public.finance_treasury
  (tenant_id,transaction_no,transaction_date,type,amount,description,
    cash_account_id,payment_method,reference_type,reference_no,
    party_name,status,notes)
 values
  (v_req.tenant_id,v_transfer_no||'-IN',v_req.transfer_date,'قبض',v_req.amount,
   'تحويل من '||v_from_name||' — '||v_req.description,
   v_req.to_cash_account_id,'تحويل داخلي','تحويل',v_transfer_no,
   v_from_name,'معتمد',v_req.notes) returning id into v_in;
 insert into public.finance_journal_entries
   (tenant_id,entry_number,entry_date,description,reference_type,reference_id,
    total_debit,total_credit,status,entry_source)
 values(v_req.tenant_id::text,v_journal_no,v_req.transfer_date,
   'تحويل داخلي '||v_transfer_no||' — '||v_req.description,
   'تحويل داخلي',v_out,v_req.amount,v_req.amount,'معتمد','آلي')
 returning id into v_journal_id;
 insert into public.finance_journal_lines(entry_id,account_id,debit,credit,description)
 values
  (v_journal_id,v_to_account,v_req.amount,0,'تحويل داخلي — حساب مستلم'),
  (v_journal_id,v_from_account,0,v_req.amount,'تحويل داخلي — حساب مصدر');
 if (select count(*) from public.finance_journal_lines where entry_id=v_journal_id)<>2 then
   raise exception 'Invalid journal lines; transaction aborted';
 end if;
 update public.wathiq_internal_transfer_requests
 set status='منفذ',approved_by_employee_id=v_actor,approved_at=clock_timestamp(),
     reference_no=v_transfer_no,journal_entry_id=v_journal_id,
     from_treasury_id=v_out,to_treasury_id=v_in
 where id=p_id;
 insert into public.wathiq_finance_approval_audit(
   tenant_id,entity_type,entity_id,action,before_status,after_status,amount,
   actor_employee_id,actor_auth_user_id,request_source,details)
 values(v_req.tenant_id,'treasury_transfer',p_id,'approve-and-post',
   'بانتظار اعتماد المالية','منفذ',v_req.amount,
   v_actor,auth.uid(),'rpc',
   jsonb_build_object('reference_no',v_transfer_no,'journal_entry_id',v_journal_id,
     'treasury_out_id',v_out,'treasury_in_id',v_in));
 return v_transfer_no;
end;
$$;

create or replace function public.wathiq_reject_internal_transfer(
 p_id bigint,p_reason text
) returns boolean language plpgsql security definer
set search_path=public,pg_temp as $$
declare v_req public.wathiq_internal_transfer_requests%rowtype;
 v_actor bigint;
begin
 if nullif(trim(coalesce(p_reason,'')),'') is null then
   raise exception 'Rejection reason required';
 end if;
 select * into v_req from public.wathiq_internal_transfer_requests
   where id=p_id for update;
 if not found then raise exception 'Transfer request not found'; end if;
 v_actor:=public.wathiq_current_employee_id(v_req.tenant_id);
 if not public.wathiq_is_finance_approver(v_req.tenant_id,'treasury_transfer',v_req.amount) then
   raise exception 'Unauthorized transfer rejection' using errcode='42501';
 end if;
 if v_req.status<>'بانتظار اعتماد المالية' then
   raise exception 'Transfer already processed';
 end if;
 update public.wathiq_internal_transfer_requests
   set status='مرفوض',rejection_reason=left(trim(p_reason),1000)
   where id=p_id;
 insert into public.wathiq_finance_approval_audit(
  tenant_id,entity_type,entity_id,action,before_status,after_status,amount,
  actor_employee_id,actor_auth_user_id,request_source,details)
 values(v_req.tenant_id,'treasury_transfer',p_id,'reject',
  'بانتظار اعتماد المالية','مرفوض',v_req.amount,v_actor,auth.uid(),
  'rpc',jsonb_build_object('reason',left(trim(p_reason),1000)));
 return true;
end;
$$;

revoke execute on function public.wathiq_request_internal_transfer(
 integer,integer,date,numeric,text,text) from public,anon;
revoke execute on function public.wathiq_execute_internal_transfer(bigint) from public,anon;
revoke execute on function public.wathiq_reject_internal_transfer(bigint,text) from public,anon;
grant execute on function public.wathiq_request_internal_transfer(
 integer,integer,date,numeric,text,text) to authenticated;
grant execute on function public.wathiq_execute_internal_transfer(bigint) to authenticated;
grant execute on function public.wathiq_reject_internal_transfer(bigint,text) to authenticated;
commit;
