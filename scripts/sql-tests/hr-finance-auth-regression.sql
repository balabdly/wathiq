-- Executed ONLY against a disposable Postgres test container.
\set ON_ERROR_STOP on
insert into public.employees(id,tenant_id,role,is_tenant_owner,is_active,permissions,hr_employee_id,username,password)
values
 (1,'11111111-1111-1111-1111-111111111111','مدير عام',true,true,'[]',10,'gm','ci-only'),
 (2,'11111111-1111-1111-1111-111111111111','مدير الموارد البشرية',false,true,'["hr"]',11,'hr','ci-only'),
 (3,'11111111-1111-1111-1111-111111111111','موظف',false,true,'[]',20,'employee','ci-only'),
 (4,'11111111-1111-1111-1111-111111111111','مدير المالية',false,true,'["finance"]',12,'finance','ci-only'),
 (5,'11111111-1111-1111-1111-111111111111',null,false,true,'[]',13,'null-role','ci-only'),
 (9,'99999999-9999-9999-9999-999999999999','مدير عام',true,true,'[]',90,'foreign','ci-only');
insert into public.hr_employees(
 id,tenant_id,employee_id,direct_manager,department,basic_salary,
 housing_allow,transport_allow,other_allow,iban,is_active
) values
 (20,'11111111-1111-1111-1111-111111111111',3,1,'Operations',5000,1000,500,0,'SA123456',true);
insert into public.hr_departments(id,tenant_id,name,manager_id)
values(1,'11111111-1111-1111-1111-111111111111','Operations',4);
insert into public.finance_expenses(id,tenant_id,status,total_amount)
values(1,'11111111-1111-1111-1111-111111111111','مسودة',250);
insert into public.finance_expenses(id,tenant_id,status,total_amount)
values(2,'11111111-1111-1111-1111-111111111111','معتمد',250);
insert into public.hr_payroll_runs(id,tenant_id,created_by,employee_count,status,total_net)
values(1,'11111111-1111-1111-1111-111111111111',2,2,'بانتظار اعتماد المالية',9000);
insert into public.hr_payroll(id,tenant_id,run_id,status)
values(1,'11111111-1111-1111-1111-111111111111',1,'مسودة'),
      (2,'11111111-1111-1111-1111-111111111111',1,'مسودة');
insert into public.hr_terminations(id,tenant_id,employee_id,hr_employee_id,last_working_day,status)
values(1,'11111111-1111-1111-1111-111111111111',3,20,current_date,'مؤقت');
insert into public.finance_accounts(id,tenant_id,code,name,is_active,is_parent)
values(10,'11111111-1111-1111-1111-111111111111','1110','Cash A',true,false),
      (11,'11111111-1111-1111-1111-111111111111','1120','Cash B',true,false);
insert into public.finance_cash_accounts(id,tenant_id,name,account_id,is_active)
values(1,'11111111-1111-1111-1111-111111111111','Cash A',10,true),
      (2,'11111111-1111-1111-1111-111111111111','Cash B',11,true);
-- The signed JWT claims are simulated in this disposable database only.
set role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":3}}',false);

do $$
declare blocked boolean:=false;
begin
 begin
   update public.finance_expenses set status='معتمد' where id=1;
 exception when sqlstate '42501' then blocked:=true;
 end;
 if not blocked then raise exception 'FAIL: ordinary employee upgraded expense status'; end if;
 blocked:=false;
 begin
   update public.finance_expenses set status='مسودة' where id=2;
 exception when sqlstate '42501' then blocked:=true;
 end;
 if not blocked then raise exception 'FAIL: ordinary employee downgraded approved document'; end if;
 blocked:=false;
 begin
   update public.finance_accounts set name='Tampered' where id=10;
 exception when sqlstate '42501' then blocked:=true;
 end;
 if not blocked then raise exception 'FAIL: ordinary employee modified ledger master'; end if;
 blocked:=false;
 begin
   perform public.wathiq_approve_financial('payroll_run',1);
 exception when others then
   blocked:=position('Approval requires CFO' in sqlerrm)>0;
 end;
 if not blocked then raise exception 'FAIL: ordinary employee approved payroll'; end if;
end;
$$;
-- HR head may prepare draft payroll, but cannot alter its lines once
-- the run is under finance review (avoids TOCTOU and approval amount changes).
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":2}}',false);
do $$
declare blocked boolean:=false;
begin
 begin
   update public.hr_payroll set status='مسودة' where id=1;
 exception when sqlstate '42501' then blocked:=true;
 end;
 if not blocked then raise exception 'FAIL: HR edited payroll while awaiting Finance'; end if;
end;
$$;
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":3}}',false);

-- SQL NULL is not 'authorized': ensure no three-valued-logic bypass.
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":5}}',false);
do $$
declare blocked boolean:=false;
begin
 begin
   perform public.wathiq_grant_finance_delegation(
      3,'purchase_order',500,now()-interval '1 minute',now()+interval '1 hour','invalid');
 exception when others then blocked:=true;
 end;
 if not blocked then raise exception 'FAIL: NULL-role employee could delegate financial authority'; end if;
 blocked:=false;
 begin
  update public.hr_payroll_runs set status='مسودة' where id=1;
 exception when others then blocked:=true;
 end;
 if not blocked then raise exception 'FAIL: NULL-role employee can edit payroll'; end if;
end;
$$;
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":3}}',false);

-- Ordinary staff can submit a transfer request but not execute or reject it.
select public.wathiq_request_internal_transfer(1,2,current_date,125.50,'Staging check',null);
do $$
declare blocked boolean:=false;
begin
 begin
   perform public.wathiq_execute_internal_transfer(1);
 exception when others then
   blocked:=position('Treasury transfer approval requires' in sqlerrm)>0;
 end;
 if not blocked then raise exception 'FAIL: ordinary employee executed treasury transfer'; end if;
end;
$$;
-- GM creates a limited and expiring authorization; ordinary employee can only
-- approve within its documented limit and workflow scope.
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":1}}',false);
select public.wathiq_grant_finance_delegation(
 3,'purchase_order',500,now()-interval '1 hour',now()+interval '1 hour','CI delegation');
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":3}}',false);
do $$
begin
 if not public.wathiq_is_finance_approver('11111111-1111-1111-1111-111111111111',
    'purchase_order',450) then raise exception 'FAIL: delegated scoped authority not accepted'; end if;
 if public.wathiq_is_finance_approver('11111111-1111-1111-1111-111111111111',
    'purchase_order',750) then raise exception 'FAIL: delegation ceiling ignored'; end if;
 if public.wathiq_is_finance_approver('11111111-1111-1111-1111-111111111111',
    'payroll_run',100) then raise exception 'FAIL: delegation scope ignored'; end if;
end;
$$;
-- CFO executes a complete transfer and payroll approval.
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":4}}',false);
select public.wathiq_execute_internal_transfer(1);
select public.wathiq_approve_financial('payroll_run',1);
do $$
begin
 if (select count(*) from public.finance_treasury where reference_type='تحويل')<>2 then
   raise exception 'FAIL: treasury transfer not double-sided'; end if;
 if (select count(*) from public.finance_journal_lines)<>2 then
   raise exception 'FAIL: double-entry journal lines missing'; end if;
 if (select sum(debit)-sum(credit) from public.finance_journal_lines)<>0 then
   raise exception 'FAIL: debits and credits do not balance'; end if;
 if (select count(*) from public.hr_payroll where run_id=1 and status='معتمد')<>2 then
   raise exception 'FAIL: payroll not approved atomically'; end if;
 -- Audit table is intentionally not readable by authenticated users.
end;
$$;
do $$
declare blocked boolean:=false;
begin
 begin
  perform public.wathiq_execute_internal_transfer(1);
 exception when others then blocked:=true;
 end;
 if not blocked then raise exception 'FAIL: transfer executed twice'; end if;
end;
$$;
-- Balanced journal posting uses one trusted atomic RPC and cannot replay.
select public.wathiq_post_journal(
  current_date,'Fixture supplier journal','فاتورة مورد',99,'يدوي',
  '[{"accountCode":"1110","debit":45,"credit":0},
    {"accountCode":"1120","debit":0,"credit":45}]'::jsonb
);
do $$
declare blocked boolean:=false;
begin
 if (select count(*) from public.finance_journal_entries
      where reference_type='فاتورة مورد' and reference_id=99 and status='معتمد')<>1 then
   raise exception 'FAIL: atomic vendor journal missing';
 end if;
 begin
   perform public.wathiq_post_journal(current_date,
    'Duplicate attempt','فاتورة مورد',99,'يدوي',
    '[{"accountCode":"1110","debit":45,"credit":0},
      {"accountCode":"1120","debit":0,"credit":45}]'::jsonb);
 exception when others then blocked:=position('already exists' in sqlerrm)>0;
 end;
 if not blocked then raise exception 'FAIL: duplicate supplier journal accepted'; end if;
 blocked:=false;
 begin
   perform public.wathiq_post_journal(current_date,
    'Bad journal','Test',100,'يدوي',
    '[{"accountCode":"1110","debit":10,"credit":0},
      {"accountCode":"1120","debit":0,"credit":9.99}]'::jsonb);
 exception when others then blocked:=position('Unbalanced journal' in sqlerrm)>0;
 end;
 if not blocked then raise exception 'FAIL: unbalanced journal accepted'; end if;
end;
$$;

-- Direct-manager and department-manager stages may only be accepted in order.
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":3}}',false);
insert into public.hr_leaves(id,tenant_id,employee_id,leave_type,start_date,end_date,days,
 status,direct_manager_id,dept_manager_id,direct_manager_status,dept_manager_status)
values(1,'11111111-1111-1111-1111-111111111111',20,'سنوية',current_date+30,
 current_date+32,3,'قيد موافقة المدير المباشر',1,4,null,null);
do $$
declare blocked boolean:=false;
begin
 begin
  update public.hr_leaves set status='موافق',direct_manager_status='موافق' where id=1;
 exception when sqlstate '42501' then blocked:=true;
 end;
 if not blocked then raise exception 'FAIL: employee approved their own leave'; end if;
end;
$$;
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":1}}',false);
update public.hr_leaves
 set direct_manager_status='موافق',status='قيد موافقة مدير الإدارة' where id=1;
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":4}}',false);
update public.hr_leaves set dept_manager_status='موافق',status='موافق' where id=1;
do $$
begin
 if (select status from public.hr_leaves where id=1)<>'موافق' then
   raise exception 'FAIL: hierarchical leave not approved'; end if;
end;
$$;
-- Unassigned leave requires director fallback; ordinary employee cannot decide.
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":2}}',false);
insert into public.hr_employees(id,tenant_id,employee_id,department,is_active)
values(21,'11111111-1111-1111-1111-111111111111',2,null,true);
insert into public.hr_leaves(
 id,tenant_id,employee_id,leave_type,start_date,end_date,days,status,
 direct_manager_id,dept_manager_id
) values(2,'11111111-1111-1111-1111-111111111111',21,'سنوية',
 current_date+40,current_date+41,2,'بانتظار الموافقة',null,null);
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":3}}',false);
do $$
declare blocked boolean:=false;
begin
 begin
   perform public.wathiq_decide_unassigned_leave(2,true,null);
 exception when sqlstate '42501' then blocked:=true;
 end;
 if not blocked then raise exception 'FAIL: employee approved orphan leave'; end if;
end;
$$;
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":1}}',false);
select public.wathiq_decide_unassigned_leave(2,true,'Director decision');
do $$
begin
 if (select status from public.hr_leaves where id=2)<>'موافق' then
   raise exception 'FAIL: director fallback failed'; end if;
end;
$$;

-- Company director finalizes a termination in one transaction and disables
-- both HR + login records. Then stale employee JWT is blocked by RLS identity.
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":1}}',false);
select public.wathiq_finalize_termination(1);
do $$
begin
 if (select is_active from public.employees where id=3) is distinct from false then
    raise exception 'FAIL: terminated employee still active'; end if;
 if (select is_active from public.hr_employees where id=20) is distinct from false then
    raise exception 'FAIL: HR profile still active'; end if;
end;
$$;
select set_config('request.jwt.claims','{"app_metadata":{"tenant_id":"11111111-1111-1111-1111-111111111111","employee_id":3}}',false);
do $$
begin
 if public.wathiq_current_employee_id('11111111-1111-1111-1111-111111111111') is not null then
  raise exception 'FAIL: inactive JWT is still authorized'; end if;
end;
$$;
reset role;
do $$
begin
 if (select count(*) from public.wathiq_finance_approval_audit
    where action='approve-and-post' and entity_type='treasury_transfer')<>1 then
   raise exception 'FAIL: treasury audit trail absent'; end if;
end;
$$;
\echo 'PASS: synthetic finance/HR security and atomic accounting regression'
