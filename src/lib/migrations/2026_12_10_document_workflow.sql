begin;
-- Phase 2: controlled numbering and outgoing approval; no email is sent.
alter table public.document_records add column workflow_status text not null default 'registered'
  check (workflow_status in ('registered','draft','submitted','approved','numbered'));
alter table public.document_records add column internal_reference text;
alter table public.document_records add column approved_by bigint;
alter table public.document_records add column approved_at timestamptz;
alter table public.document_records add constraint document_reference_unique unique(tenant_id,internal_reference);
alter table public.document_record_events drop constraint document_record_events_action_check;
alter table public.document_record_events add constraint document_record_events_action_check
  check(action in ('created','project_linked','project_unlinked','submitted','approved','returned','numbered'));
create table public.document_number_counters(
 tenant_id uuid not null references public.tenants(id),
 kind text not null check(kind in ('legal','incoming','outgoing','internal')),
 ref_year integer not null check(ref_year between 2000 and 9999),
 last_number bigint not null check(last_number>0),
 primary key(tenant_id,kind,ref_year)
);
alter table public.document_number_counters enable row level security;
revoke all on public.document_number_counters from public,anon,authenticated;
create function public.wathiq_document_next_reference(p_tenant uuid,p_kind text)
returns text language plpgsql security definer set search_path='' as $$
declare y integer := extract(year from now() at time zone 'Asia/Riyadh')::integer; n bigint; prefix text;
begin
 prefix:=case p_kind when 'legal' then 'DOC' when 'incoming' then 'INC' when 'outgoing' then 'OUT' when 'internal' then 'MEM' end;
 insert into public.document_number_counters(tenant_id,kind,ref_year,last_number) values(p_tenant,p_kind,y,1)
 on conflict(tenant_id,kind,ref_year) do update set last_number=public.document_number_counters.last_number+1 returning last_number into n;
 return prefix||'-'||y::text||'-'||lpad(n::text,greatest(5,length(n::text)),'0');
end;
$$;
revoke all on function public.wathiq_document_next_reference(uuid,text) from public,anon,authenticated;
-- AFTER INSERT avoids consuming a number on an idempotent duplicate request.
create function public.wathiq_document_after_insert()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='outgoing' then
 update public.document_records set workflow_status='draft' where id=new.id;
 else
 update public.document_records set workflow_status='registered',internal_reference=public.wathiq_document_next_reference(new.tenant_id,new.kind) where id=new.id;
 end if;
 return new;
end;
$$;
revoke all on function public.wathiq_document_after_insert() from public,anon,authenticated;
create trigger document_initialize_after_insert after insert on public.document_records for each row execute function public.wathiq_document_after_insert();
-- Backfill pre-existing rows without marking outgoing records approved.
update public.document_records set workflow_status='draft' where kind='outgoing';
update public.document_records set internal_reference=public.wathiq_document_next_reference(tenant_id,kind) where kind<>'outgoing' and internal_reference is null;

create function public.wathiq_document_transition(p_tenant uuid,p_record bigint,p_action text)
returns void language plpgsql security definer set search_path='' as $$
declare v_actor bigint:=public.wathiq_current_employee_id(p_tenant); r public.document_records; v_approve boolean;
begin
 if auth.uid() is null or v_actor is null then raise exception 'Access denied' using errcode='42501'; end if;
 select * into r from public.document_records where tenant_id=p_tenant and id=p_record for update;
 if not found or public.wathiq_document_access(p_tenant,r.confidentiality='restricted') is distinct from 'edit' or r.kind<>'outgoing' then
 raise exception 'Outgoing record unavailable' using errcode='42501'; end if;
 select exists(select 1 from public.employees e where e.tenant_id=p_tenant and e.id=v_actor
 and (e.is_tenant_owner or e.role='مدير عام' or e.permissions ? 'documents_approve')) into v_approve;
 case
 when p_action='submitted' and r.workflow_status='draft' then
   update public.document_records set workflow_status='submitted' where id=r.id;
 when p_action='approved' and r.workflow_status='submitted' and v_approve and v_actor<>r.created_by then
   update public.document_records set workflow_status='approved',approved_by=v_actor,approved_at=now() where id=r.id;
 when p_action='returned' and r.workflow_status='submitted' and v_approve and v_actor<>r.created_by then
   update public.document_records set workflow_status='draft' where id=r.id;
 when p_action='numbered' and r.workflow_status='approved' and v_approve then
   update public.document_records set workflow_status='numbered',internal_reference=public.wathiq_document_next_reference(p_tenant,'outgoing') where id=r.id;
 else raise exception 'Transition not allowed' using errcode='42501';
 end case;
 insert into public.document_record_events(tenant_id,record_id,actor_id,action) values(p_tenant,r.id,v_actor,p_action);
end;
$$;
revoke all on function public.wathiq_document_transition(uuid,bigint,text) from public,anon;
grant execute on function public.wathiq_document_transition(uuid,bigint,text) to authenticated;
commit;
