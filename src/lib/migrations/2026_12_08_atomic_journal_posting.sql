-- STAGING ONLY: atomic journal creation and posting.
-- Replaces browser-side header+lines writes which could leave orphan records.
-- Requires a valid CFO/GM/delegation at execution, not any local JS role.
begin;

create or replace function public.wathiq_post_journal(
 p_date date,p_description text,p_reference_type text,
 p_reference_id integer,p_source text,p_lines jsonb
) returns jsonb language plpgsql security definer
set search_path=public,pg_temp as $$
declare v_tenant uuid;
 v_actor bigint;
 v_line jsonb;
 v_code text;
 v_account_id int;
 v_debit numeric;
 v_credit numeric;
 v_total_debit numeric:=0;
 v_total_credit numeric:=0;
 v_seq text;
 v_entry_id int;
 v_lines integer:=0;
 v_count int;
begin
 if auth.uid() is null or nullif(auth.jwt()->'app_metadata'->>'tenant_id','') is null then
   raise exception 'Authenticated session required' using errcode='42501';
 end if;
 v_tenant:=(auth.jwt()->'app_metadata'->>'tenant_id')::uuid;
 v_actor:=public.wathiq_current_employee_id(v_tenant);
 if v_actor is null then raise exception 'Inactive employee cannot post' using errcode='42501'; end if;
 if p_date is null or nullif(trim(coalesce(p_description,'')),'') is null
    or nullif(trim(coalesce(p_reference_type,'')),'') is null
    or p_source not in ('آلي','يدوي')
    or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 2 and 100 then
   raise exception 'Invalid journal submission';
 end if;
 if exists(select 1 from public.finance_fiscal_periods
    where tenant_id=v_tenant::text and year=extract(year from p_date)::integer
      and month=extract(month from p_date)::integer and status='مقفلة') then
   raise exception 'Cannot post in a closed fiscal period' using errcode='42501';
 end if;
 for v_line in select value from jsonb_array_elements(p_lines) loop
   v_lines:=v_lines+1;
   if jsonb_typeof(v_line)<>'object' then raise exception 'Journal line must be an object'; end if;
   v_code:=nullif(trim(v_line->>'accountCode'),'');
   if v_code is null or (v_line->>'debit') !~ '^[0-9]+(\.[0-9]{1,2})?$'
     or (v_line->>'credit') !~ '^[0-9]+(\.[0-9]{1,2})?$' then
     raise exception 'Amounts must be nonnegative with maximum two decimals';
   end if;
   v_debit:=(v_line->>'debit')::numeric;
   v_credit:=(v_line->>'credit')::numeric;
   if (v_debit=0 and v_credit=0) or (v_debit>0 and v_credit>0)
     or v_debit>1000000000 or v_credit>1000000000 then
     raise exception 'Every journal line must have exactly one nonzero debit or credit';
   end if;
   select count(*) into v_count
     from public.finance_accounts a where a.tenant_id=v_tenant::text and a.code=v_code
       and a.is_active=true and coalesce(a.is_parent,false)=false;
   if v_count<>1 then raise exception 'Journal account not found or inactive: %',v_code; end if;
   v_total_debit:=v_total_debit+v_debit;
   v_total_credit:=v_total_credit+v_credit;
 end loop;
 if v_total_debit<>v_total_credit or v_total_debit<=0 then
   raise exception 'Unbalanced journal, debits and credits must match to the halala';
 end if;
 if not public.wathiq_is_finance_approver(v_tenant,'journal',v_total_debit) then
   raise exception 'Final journal posting requires CFO, director or delegated authority'
     using errcode='42501';
 end if;

 -- Lock by tenant + source to prevent concurrent duplicates for one-time records.
 if p_reference_id is not null then
   perform pg_advisory_xact_lock(hashtext(v_tenant::text||p_reference_type),p_reference_id);
   if p_reference_type in ('فاتورة مبيعات','فاتورة مورد','تسوية نهاية خدمة',
      'تعويض إجازة','رواتب','مخصص نهاية خدمة','إهلاك','أصل','استبعاد')
     and exists(select 1 from public.finance_journal_entries j
      where j.tenant_id=v_tenant::text and j.reference_type=p_reference_type
        and j.reference_id=p_reference_id and j.status='معتمد') then
       raise exception 'A posted journal already exists for this source';
   end if;
 end if;

 v_seq:=public.next_doc_number(v_tenant::text,'JE','JE');
 if v_seq is null then raise exception 'Could not obtain journal number'; end if;
 insert into public.finance_journal_entries
   (tenant_id,entry_number,entry_date,description,reference_type,reference_id,
    total_debit,total_credit,status,entry_source,created_by)
 values (v_tenant::text,v_seq,p_date,trim(p_description),trim(p_reference_type),
    p_reference_id,v_total_debit,v_total_credit,'معتمد',p_source,v_actor::text)
 returning id into v_entry_id;
 for v_line in select value from jsonb_array_elements(p_lines) loop
   v_code:=trim(v_line->>'accountCode');
   select a.id into v_account_id from public.finance_accounts a
     where a.tenant_id=v_tenant::text and a.code=v_code
       and a.is_active=true and coalesce(a.is_parent,false)=false;
   if v_account_id is null then raise exception 'Account disappeared while posting'; end if;
   insert into public.finance_journal_lines
    (entry_id,account_id,debit,credit,description,cost_center_id)
   values(v_entry_id,v_account_id,(v_line->>'debit')::numeric,
      (v_line->>'credit')::numeric,
      nullif(trim(coalesce(v_line->>'description','')),''),
      nullif(v_line->>'costCenterId','')::integer);
 end loop;
 if (select count(*) from public.finance_journal_lines where entry_id=v_entry_id)<>v_lines then
   raise exception 'Journal lines were not posted completely';
 end if;
 insert into public.wathiq_finance_approval_audit
  (tenant_id,entity_type,entity_id,action,after_status,amount,
    actor_employee_id,actor_auth_user_id,request_source,details)
 values (v_tenant,'journal',v_entry_id,'post','معتمد',v_total_debit,
   v_actor,auth.uid(),'rpc',
   jsonb_build_object('document_no',v_seq,'line_count',v_lines,
     'reference_type',p_reference_type,'reference_id',p_reference_id));
 return jsonb_build_object('entryId',v_entry_id,'entryNumber',v_seq);
end;
$$;

revoke execute on function public.wathiq_post_journal(
 date,text,text,integer,text,jsonb) from public,anon;
grant execute on function public.wathiq_post_journal(
 date,text,text,integer,text,jsonb) to authenticated;
commit;
