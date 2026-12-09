-- Disposable database only. Execute after the operations migration.
begin;
insert into public.tenants values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
insert into public.employees(id,tenant_id,role,is_active,permissions) values
 (901,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','مهندس',true,'["operations_edit"]'),
 (902,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','مدير المالية',true,'["finance"]'),
 (903,'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','مدير عام',true,'[]'),
 (904,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','محاسب',true,'["finance"]'),
 (905,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','مهندس',false,'["operations_edit"]'),
 (906,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','مدير عام',true,'[]');
insert into public.projects values
 (91,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','WO-91'),
 (92,'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','WO-92'),
 (93,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','WO-93');
insert into public.framework_contracts values (81,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
 (82,'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
insert into public.project_extracts(project_id,tenant_id,status)
 values (93,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','draft');

create function pg_temp.actor(p_id bigint,p_tenant uuid) returns void language plpgsql as $$
begin
 perform set_config('request.jwt.claim.sub','dddddddd-dddd-dddd-dddd-dddddddddddd',true);
 perform set_config('request.jwt.claims',jsonb_build_object('app_metadata',
   jsonb_build_object('tenant_id',p_tenant,'employee_id',p_id))::text,true);
end;
$$;

-- Test as the PostgREST role, with trusted app_metadata as in the existing fixture.
set local role authenticated;
do $$
declare
  a constant uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  b constant uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  payload constant jsonb := '{"title":"Patrol","asset":"Feeder 1","source":"verbal","reference":"Dispatch","project":"91","contract":"81","cost":"OPEX","request":"aaaaaaaa-0000-0000-0000-000000000091"}';
  oid bigint;
  order_ref text;
begin
  perform pg_temp.actor(901,a);
  begin
    perform public.wathiq_operations_change(a,'create',null,payload || '{"project":"92"}');
    raise exception 'cross-company project accepted' using errcode='XX000';
  exception when raise_exception then null; end;
  begin
    perform public.wathiq_operations_change(a,'create',null,payload || '{"contract":"82"}');
    raise exception 'cross-company contract accepted' using errcode='XX000';
  exception when raise_exception then null; end;
  oid := public.wathiq_operations_change(a,'create',null,payload);
  if oid is distinct from public.wathiq_operations_change(a,'create',null,payload) then
    raise exception 'retry created another order';
  end if;
  select internal_ref into order_ref from public.operations_orders where id=oid;
  if order_ref is distinct from 'OM-' || oid::text then raise exception 'missing stable reference'; end if;
  begin
    update public.operations_orders set claim_status='approved' where id=oid;
    raise exception 'direct write accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.wathiq_operations_change(a,'start',oid,'{}');
    raise exception 'planning guard bypassed';
  exception when invalid_parameter_value then null; end;
  perform public.wathiq_operations_change(a,'plan',oid,'{"text":"Crew and permit","date":"2026-12-12"}');
  perform public.wathiq_operations_change(a,'start',oid,'{}');
  perform public.wathiq_operations_change(a,'complete',oid,'{"text":"Replaced fitting"}');
  perform public.wathiq_operations_change(a,'accept',oid,'{"text":"Certificate 1"}');
  perform public.wathiq_operations_change(a,'submit',oid,'{"amount":"100"}');
  begin
    perform public.wathiq_operations_change(a,'submit',oid,'{"amount":"100"}');
    raise exception 'duplicate submission accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.wathiq_operations_change(a,'approve',oid,'{}');
    raise exception 'operator approved claim';
  exception when insufficient_privilege then null; end;
  perform public.wathiq_operations_change(a,'close',oid,'{"text":"Closed technically"}');

  perform pg_temp.actor(902,a);
  perform public.wathiq_operations_change(a,'budget',oid,'{"text":"available"}');
  begin
    perform public.wathiq_operations_change(a,'approve',oid,'{}');
    raise exception 'approved without official order' using errcode='XX000';
  exception when raise_exception then null; end;

  perform pg_temp.actor(901,a);
  begin
    perform public.wathiq_operations_change(a,'official',oid,'{"text":"WO-93"}');
    raise exception 'legacy project claim duplicated';
  exception when unique_violation then null; end;
  perform public.wathiq_operations_change(a,'official',oid,'{"text":"WO-91"}');

  perform pg_temp.actor(904,a);
  begin
    perform public.wathiq_operations_change(a,'approve',oid,'{}');
    raise exception 'unapproved accountant approved claim';
  exception when insufficient_privilege then null; end;
  perform pg_temp.actor(905,a);
  if exists (select 1 from public.operations_orders) then raise exception 'inactive session can read'; end if;
  perform pg_temp.actor(903,b);
  if exists (select 1 from public.operations_orders) then raise exception 'company B can read company A'; end if;
  begin
    perform public.wathiq_operations_change(a,'approve',oid,'{}');
    raise exception 'company B can approve company A';
  exception when insufficient_privilege then null; end;

  perform pg_temp.actor(902,a);
  perform public.wathiq_operations_change(a,'approve',oid,'{}');
  begin
    perform public.wathiq_operations_change(a,'invoice',oid,'{"text":"MISSING"}');
    raise exception 'missing invoice accepted' using errcode='XX000';
  exception when raise_exception then null; end;
  if not exists(select 1 from public.operations_orders where id=oid and internal_ref=order_ref
     and claim_status='approved' and billing_status='unbilled' and execution_status='closed'
     and collection_status='uncollected') then raise exception 'independent state is incorrect'; end if;
end $$;

reset role;
do $$
declare oid bigint; ref text;
begin
  select id,internal_ref into strict oid,ref from public.operations_orders;
  begin
    insert into public.project_extracts(project_id,tenant_id,status)
      values(91,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','draft');
    raise exception 'legacy path accepted a duplicate';
  exception when unique_violation then null; end;
  begin
    update public.projects set wo_number=' wo-91 ' where id=93;
    raise exception 'legacy work order renumbering produced a duplicate';
  exception when unique_violation then null; end;
  insert into public.finance_invoices(id,tenant_id,status,total_amount,invoice_number,extract_ref,project_id,subtotal)
   values (91,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','مرسلة',115,'INV-91',ref,91,100);
  insert into public.finance_expenses(id,tenant_id,status,total_amount,expense_number,project_id)
   values (91,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','معتمد',20,'EXP-91',91);
  begin
    insert into public.finance_invoices(id,tenant_id,status,total_amount,invoice_number,extract_ref,project_id,subtotal)
     values (92,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','مسودة',115,'INV-92',lower(ref),91,100);
    raise exception 'a duplicate finance invoice was accepted';
  exception when unique_violation then null; end;
end $$;

set local role authenticated;
do $$
declare a constant uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; oid bigint;
begin
  perform pg_temp.actor(902,a);
  select id into strict oid from public.operations_orders;
  perform public.wathiq_operations_change(a,'cost',oid,'{"text":"EXP-91"}');
  if not exists(select 1 from public.operations_costs where order_id=oid and amount=20) then
    raise exception 'approved finance cost was not linked';
  end if;
  begin
    perform public.wathiq_operations_change(a,'cost',oid,'{"text":"EXP-91"}');
    raise exception 'expense was linked twice';
  exception when unique_violation then null; end;
  perform public.wathiq_operations_change(a,'invoice',oid,'{"text":"INV-91"}');
  perform public.wathiq_operations_change(a,'collect',oid,'{"amount":"50"}');
  if not exists(select 1 from public.operations_orders where id=oid and collection_status='partial') then
    raise exception 'partial collection missing';
  end if;
  begin
    perform public.wathiq_operations_change(a,'collect',oid,'{"amount":"116"}');
    raise exception 'over-collection accepted' using errcode='XX000';
  exception when raise_exception then null; end;
  perform public.wathiq_operations_change(a,'collect',oid,'{"amount":"115"}');
  if not exists(select 1 from public.operations_orders where id=oid and collection_status='collected') then
    raise exception 'complete collection missing';
  end if;

  perform pg_temp.actor(906,a);
  perform public.wathiq_operations_change(a,'configure',null,
   '{"planning":"Dispatch plan","execution":"Fieldwork","acceptance":"Handover","direct":true}');
  oid := public.wathiq_operations_change(a,'create',null,
   '{"title":"Fault","asset":"Circuit","source":"written","reference":"Dispatch","cost":"CAPEX","official":"WO-94","request":"aaaaaaaa-0000-0000-0000-000000000094"}');
  perform public.wathiq_operations_change(a,'start',oid,'{}');
  perform public.wathiq_operations_change(a,'complete',oid,'{"text":"Done"}');
  perform public.wathiq_operations_change(a,'accept',oid,'{"text":"Accepted"}');
  perform public.wathiq_operations_change(a,'submit',oid,'{"amount":"10"}');
  perform public.wathiq_operations_change(a,'budget',oid,'{"text":"available"}');
  begin
    perform public.wathiq_operations_change(a,'approve',oid,'{}');
    raise exception 'creator approved own claim';
  exception when invalid_parameter_value then null; end;
end $$;

rollback;
