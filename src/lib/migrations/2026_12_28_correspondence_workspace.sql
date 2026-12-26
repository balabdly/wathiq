begin;

create table public.document_topics (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id),
  title text not null check (length(btrim(title)) between 1 and 160),
  project_id bigint references public.projects(id),
  confidentiality text not null check (confidentiality in ('normal','restricted')),
  created_by bigint not null,
  created_at timestamptz not null default now(),
  unique(tenant_id,id)
);

create table public.document_context (
  tenant_id uuid not null,
  record_id bigint not null,
  topic_id bigint,
  reply_to bigint,
  quotation_id bigint,
  quotation_reference text,
  correspondence_type text not null default 'letter' check (correspondence_type in ('letter','invitation')),
  email_from text check (length(email_from)<=320),
  email_to text check (length(email_to)<=1200),
  email_body text check (length(email_body)<=20000),
  email_at timestamptz,
  primary key(tenant_id,record_id),
  foreign key(tenant_id,record_id) references public.document_records(tenant_id,id),
  foreign key(tenant_id,reply_to) references public.document_records(tenant_id,id),
  foreign key(tenant_id,topic_id) references public.document_topics(tenant_id,id),
  check (record_id is distinct from reply_to)
);
create index document_topics_tenant_idx on public.document_topics(tenant_id,id);
create index document_context_topic_idx on public.document_context(tenant_id,topic_id);
create index document_context_reply_idx on public.document_context(tenant_id,reply_to);

alter table public.document_topics enable row level security;
alter table public.document_context enable row level security;
revoke all on public.document_topics,public.document_context from public,anon,authenticated;
grant select on public.document_topics,public.document_context to authenticated;
create policy document_topics_read on public.document_topics for select to authenticated using (
  public.wathiq_document_access(tenant_id,confidentiality='restricted') is not null
  and (project_id is null or (
    public.wathiq_document_project_access(tenant_id)
    and exists(select 1 from public.projects p where p.id=project_id and p.tenant_id=document_topics.tenant_id)
  ))
);
create policy document_context_read on public.document_context for select to authenticated using (
  exists(select 1 from public.document_records r where r.tenant_id=document_context.tenant_id and r.id=record_id)
);

create function public.wathiq_create_document_topic(p_tenant uuid,p_title text,p_project bigint,p_restricted boolean)
returns bigint language plpgsql security definer set search_path='' as $$
declare v_id bigint; v_actor bigint:=public.wathiq_current_employee_id(p_tenant);
begin
  if v_actor is null or public.wathiq_document_access(p_tenant,coalesce(p_restricted,true)) is distinct from 'edit'
    or (p_project is not null and (not public.wathiq_document_project_access(p_tenant)
      or not exists(select 1 from public.projects where id=p_project and tenant_id=p_tenant)))
  then raise insufficient_privilege; end if;

  insert into public.document_topics(tenant_id,title,project_id,confidentiality,created_by)
  values(p_tenant,btrim(p_title),p_project,case when p_restricted is false then 'normal' else 'restricted' end,v_actor)
  returning id into v_id;
  return v_id;
end;
$$;

-- Create the record, its thread and project links in a single transaction.
create function public.wathiq_save_correspondence(p_tenant uuid,p_request uuid,p_fields jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare
  v_actor bigint:=public.wathiq_current_employee_id(p_tenant);
  v_kind text:=p_fields->>'kind';
  v_channel text:=p_fields->>'channel';
  v_level text:=p_fields->>'confidentiality';
  v_type text:=coalesce(p_fields->>'type','letter');
  v_reply bigint:=(p_fields->>'reply_to')::bigint;
  v_topic bigint:=(p_fields->>'topic')::bigint;
  v_project bigint:=(p_fields->>'project')::bigint;
  v_quote bigint:=(p_fields->>'quotation')::bigint;
  v_quote_ref text;
  v_quote_project bigint;
  v_parent public.document_records;
  v_parent_context public.document_context;
  v_topic_record public.document_topics;
  v_email_at timestamptz:=(p_fields->>'email_at')::timestamptz;
  v_record bigint;
  v_link bigint;
begin
  if v_actor is null or v_level is null or v_level not in ('normal','restricted')
    or public.wathiq_document_access(p_tenant,v_level='restricted') is distinct from 'edit'
  then raise insufficient_privilege; end if;
  if v_type not in ('letter','invitation')
    or (v_type='invitation' and (v_kind is distinct from 'outgoing' or v_channel is distinct from 'letter'))
  then raise exception 'Invalid correspondence type' using errcode='22023'; end if;

  if v_reply is not null then
    select * into v_parent from public.document_records where tenant_id=p_tenant and id=v_reply;
    if not found or public.wathiq_document_access(p_tenant,v_parent.confidentiality='restricted') is null
      or (v_parent.confidentiality='restricted' and v_level<>'restricted')
    then raise insufficient_privilege; end if;
    select * into v_parent_context from public.document_context where tenant_id=p_tenant and record_id=v_reply;
    v_topic:=coalesce(v_topic,v_parent_context.topic_id);
    if v_quote is null then
      v_quote:=v_parent_context.quotation_id;
      v_quote_ref:=v_parent_context.quotation_reference;
    end if;
  end if;

  if v_topic is not null then
    select * into v_topic_record from public.document_topics where tenant_id=p_tenant and id=v_topic;
    if not found or public.wathiq_document_access(p_tenant,v_topic_record.confidentiality='restricted') is null
      or (v_topic_record.confidentiality='restricted' and v_level<>'restricted')
      or (v_topic_record.project_id is not null and not public.wathiq_document_project_access(p_tenant))
    then raise insufficient_privilege; end if;
  end if;

  if (p_fields->>'quotation') is not null then
    if not exists(select 1 from public.employees e where e.id=v_actor and e.tenant_id=p_tenant
      and (e.is_tenant_owner or e.role='مدير عام' or e.permissions ? 'finance'))
    then raise insufficient_privilege; end if;
    select q.quote_number, nullif(to_jsonb(q)->>'project_id','')::bigint into v_quote_ref,v_quote_project
    from public.finance_quotations q where q.id=v_quote and q.tenant_id=p_tenant;
    if not found then raise insufficient_privilege; end if;
  end if;

  if v_channel='email' and (v_kind not in ('incoming','outgoing') or v_email_at is null
    or v_email_at>now() or length(btrim(coalesce(p_fields->>'email_from','')))=0
    or length(btrim(coalesce(p_fields->>'email_to','')))=0)
  then raise exception 'Provide sender, recipient and actual email time' using errcode='22023'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text||':'||p_request::text,0));
  select id into v_record from public.document_records
  where tenant_id=p_tenant and request_id=p_request and created_by=v_actor
    and public.wathiq_document_access(p_tenant,confidentiality='restricted')='edit';
  if found then return v_record; end if;

  if v_kind='outgoing' and v_channel='letter' then
    v_record:=public.wathiq_create_outgoing_letter(p_tenant,p_request,p_fields->>'subject',
      p_fields->>'counterparty',p_fields->>'reference',(p_fields->>'date')::date,
      (p_fields->>'due')::date,v_level,p_fields->>'body');
  else
    v_record:=public.wathiq_document_create(p_tenant,p_request,v_kind,p_fields->>'subject',v_channel,
      p_fields->>'counterparty',p_fields->>'reference',
      case when v_channel='email' then (v_email_at at time zone 'Asia/Riyadh')::date else (p_fields->>'date')::date end,
      (p_fields->>'expires')::date,(p_fields->>'due')::date,v_level);
  end if;

  insert into public.document_context(tenant_id,record_id,topic_id,reply_to,quotation_id,quotation_reference,
    correspondence_type,email_from,email_to,email_body,email_at)
  values(p_tenant,v_record,v_topic,v_reply,v_quote,v_quote_ref,v_type,
    case when v_channel='email' then btrim(p_fields->>'email_from') end,
    case when v_channel='email' then btrim(p_fields->>'email_to') end,
    case when v_channel='email' then p_fields->>'email_body' end,
    case when v_channel='email' then v_email_at end);

  if v_kind='outgoing' and v_channel='email' then
    update public.document_records set workflow_status='registered' where tenant_id=p_tenant and id=v_record;
  end if;

  for v_link in
    select distinct project from (
      select v_project as project
      union all select v_topic_record.project_id
      union all select v_quote_project where public.wathiq_document_project_access(p_tenant)
      union all select l.project_id from public.document_project_links l
        where l.tenant_id=p_tenant and l.record_id=v_reply and public.wathiq_document_project_access(p_tenant)
    ) projects where project is not null
  loop
    perform public.wathiq_document_link_project(p_tenant,v_record,v_link,true);
  end loop;
  return v_record;
end;
$$;

create function public.wathiq_link_document_topic(p_tenant uuid,p_record bigint,p_topic bigint)
returns void language plpgsql security definer set search_path='' as $$
declare
  v_record public.document_records;
  v_topic public.document_topics;
begin
  select * into v_record from public.document_records where tenant_id=p_tenant and id=p_record for update;
  if not found or public.wathiq_document_access(p_tenant,v_record.confidentiality='restricted') is distinct from 'edit'
  then raise insufficient_privilege; end if;
  if p_topic is not null then
    select * into v_topic from public.document_topics where tenant_id=p_tenant and id=p_topic;
    if not found or public.wathiq_document_access(p_tenant,v_topic.confidentiality='restricted') is null
      or (v_topic.confidentiality='restricted' and v_record.confidentiality<>'restricted')
    then raise insufficient_privilege; end if;
    if v_topic.project_id is not null then
      perform public.wathiq_document_link_project(p_tenant,p_record,v_topic.project_id,true);
    end if;
  end if;
  insert into public.document_context(tenant_id,record_id,topic_id) values(p_tenant,p_record,p_topic)
  on conflict(tenant_id,record_id) do update set topic_id=excluded.topic_id;
end;
$$;

revoke all on function public.wathiq_create_document_topic(uuid,text,bigint,boolean),
  public.wathiq_save_correspondence(uuid,uuid,jsonb), public.wathiq_link_document_topic(uuid,bigint,bigint) from public,anon,authenticated;
grant execute on function public.wathiq_create_document_topic(uuid,text,bigint,boolean),
  public.wathiq_save_correspondence(uuid,uuid,jsonb), public.wathiq_link_document_topic(uuid,bigint,bigint) to authenticated;

alter table public.document_number_counters drop constraint document_number_counters_kind_check;
alter table public.document_number_counters add constraint document_number_counters_kind_check
  check(kind in ('legal','incoming','outgoing','internal','invitation'));

create or replace function public.wathiq_document_next_reference(p_tenant uuid,p_kind text)
returns text language plpgsql security definer set search_path='' as $$
declare y integer := extract(year from now() at time zone 'Asia/Riyadh')::integer; n bigint; prefix text;
begin
 prefix:=case p_kind when 'legal' then 'DOC' when 'incoming' then 'INC' when 'outgoing' then 'OUT' when 'internal' then 'MEM' when 'invitation' then 'INV' end;
 insert into public.document_number_counters(tenant_id,kind,ref_year,last_number) values(p_tenant,p_kind,y,1)
 on conflict(tenant_id,kind,ref_year) do update set last_number=public.document_number_counters.last_number+1 returning last_number into n;
 return prefix||'-'||y::text||'-'||lpad(n::text,greatest(5,length(n::text)),'0');
end;
$$;
create or replace function public.wathiq_document_transition(p_tenant uuid,p_record bigint,p_action text)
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
   update public.document_records set workflow_status='numbered',internal_reference=public.wathiq_document_next_reference(p_tenant,case when exists (
     select 1 from public.document_context c where c.tenant_id=p_tenant and c.record_id=r.id and c.correspondence_type='invitation'
   ) then 'invitation' else 'outgoing' end) where id=r.id;
 else raise exception 'Transition not allowed' using errcode='42501';
 end case;
 insert into public.document_record_events(tenant_id,record_id,actor_id,action) values(p_tenant,r.id,v_actor,p_action);
end;
$$;
create or replace function public.wathiq_document_letter_setup(p_tenant uuid,p_changes jsonb default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  cfg public.document_letter_settings;
  v_signer bigint;
  v_key text;
  v_png text;
begin
  if not public.wathiq_document_letter_admin(p_tenant) then raise insufficient_privilege; end if;
  if p_changes is not null then
    v_signer := (p_changes->>'signer_id')::bigint;
    if v_signer is not null and not exists (select 1 from public.employees e
      where e.id=v_signer and e.tenant_id=p_tenant and e.is_active and
      (e.is_tenant_owner or e.role='مدير عام' or (e.permissions ? 'documents_edit' and e.permissions ? 'documents_approve')))
    then raise exception 'Select an eligible letter signatory' using errcode='23514'; end if;
    foreach v_key in array array['signature_png','stamp_png'] loop
      v_png := p_changes->>v_key;
      if v_png is not null and (length(v_png)>350000 or v_png !~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$')
      then raise exception 'Upload a PNG up to 250 KB' using errcode='23514'; end if;
    end loop;
    insert into public.document_letter_settings as s(tenant_id,signer_id,signer_title,signature_png,stamp_png,use_signature,use_stamp)
    values(p_tenant,v_signer,left(nullif(btrim(p_changes->>'signer_title'),''),150),p_changes->>'signature_png',p_changes->>'stamp_png',
      coalesce((p_changes->>'use_signature')::boolean,false),coalesce((p_changes->>'use_stamp')::boolean,false))
    on conflict(tenant_id) do update set signer_id=excluded.signer_id,signer_title=excluded.signer_title,
      use_signature=excluded.use_signature,use_stamp=excluded.use_stamp,
      signature_png=case when p_changes ? 'signature_png' then excluded.signature_png else s.signature_png end,
      stamp_png=case when p_changes ? 'stamp_png' then excluded.stamp_png else s.stamp_png end;
  end if;
  select * into cfg from public.document_letter_settings where tenant_id=p_tenant;
  return jsonb_build_object('signer_id',cfg.signer_id,'signer_title',cfg.signer_title,
    'use_signature',cfg.use_signature,'use_stamp',cfg.use_stamp,
    'signature_exists',cfg.signature_png is not null,'stamp_exists',cfg.stamp_png is not null,
    'numbering',(
      select jsonb_agg(jsonb_build_object(
        'kind', prefixes.kind, 'prefix', prefixes.prefix, 'year', current_year.year,
        'last', counters.last_number, 'next', coalesce(counters.last_number,0)+1
      ) order by prefixes.ordering)
      from (values ('outgoing','OUT',1),('invitation','INV',2),('incoming','INC',3),('internal','MEM',4),('legal','DOC',5))
        as prefixes(kind,prefix,ordering)
      cross join (select extract(year from now() at time zone 'Asia/Riyadh')::integer as year) current_year
      left join public.document_number_counters counters
        on counters.tenant_id=p_tenant and counters.kind=prefixes.kind and counters.ref_year=current_year.year
    ),
    'employees',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'name',e.name) order by e.name)
      from public.employees e where e.tenant_id=p_tenant and e.is_active and
        (e.is_tenant_owner or e.role='مدير عام' or (e.permissions ? 'documents_edit' and e.permissions ? 'documents_approve'))),'[]'::jsonb));
end;
$$;

create function public.wathiq_save_document_template(p_tenant uuid,p_settings jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.wathiq_document_letter_admin(p_tenant) then raise insufficient_privilege; end if;
  if coalesce(p_settings->>'template','') not in ('classic','modern','minimal','branded')
    or coalesce(p_settings->>'primary_color','') !~ '^#[a-fA-F0-9]{6}$'
    or length(coalesce(p_settings->>'header_text',''))>300
    or length(coalesce(p_settings->>'footer_text',''))>300
    or jsonb_typeof(p_settings->'show_logo') is distinct from 'boolean'
  then raise exception 'Invalid letter template settings' using errcode='22023'; end if;
  update public.tenants set print_settings=coalesce(print_settings::jsonb,'{}'::jsonb) ||
    jsonb_build_object('letter_override',jsonb_build_object(
      'template',p_settings->>'template','primary_color',p_settings->>'primary_color',
      'header_text',coalesce(p_settings->>'header_text',''),'footer_text',coalesce(p_settings->>'footer_text',''),
      'show_logo',(p_settings->>'show_logo')::boolean))
  where id=p_tenant;
end;
$$;
revoke all on function public.wathiq_save_document_template(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.wathiq_save_document_template(uuid,jsonb) to authenticated;

-- A saved editor draft is the original for a system-generated letter.
-- Uploaded files still require scanning, and external-only records require a clean original.
create or replace function public.wathiq_document_guard_submission()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.kind='outgoing' and new.workflow_status='submitted' and old.workflow_status='draft' then
    if exists(select 1 from public.document_attachments a
      where a.tenant_id=new.tenant_id and a.record_id=new.id and a.scan_status<>'clean')
    or not (
      (new.channel='letter' and exists(select 1 from public.document_letter_bodies b
        where b.tenant_id=new.tenant_id and b.record_id=new.id and btrim(b.body)<>''))
      or exists(select 1 from public.document_attachments a
        where a.tenant_id=new.tenant_id and a.record_id=new.id and a.scan_status='clean')
    ) then
      raise exception 'A saved letter or verified original is required, and all attachments must be clean'
        using errcode='23514';
    end if;
  end if;
  return new;
end;
$$;

create function public.wathiq_search_correspondence_text(p_tenant uuid,p_term text)
returns setof bigint language sql stable security definer set search_path='' as $$
  select r.id
  from public.document_records r
  left join public.document_letter_bodies letter on letter.tenant_id=r.tenant_id and letter.record_id=r.id
  left join public.document_context context on context.tenant_id=r.tenant_id and context.record_id=r.id
  where r.tenant_id=p_tenant and length(btrim(p_term)) between 2 and 150
    and public.wathiq_document_access(p_tenant,r.confidentiality='restricted') is not null
    and (strpos(lower(letter.body),lower(btrim(p_term)))>0
      or strpos(lower(context.email_body),lower(btrim(p_term)))>0)
  order by r.record_date desc,r.id desc
  limit 1000
$$;
revoke all on function public.wathiq_search_correspondence_text(uuid,text) from public,anon,authenticated;
grant execute on function public.wathiq_search_correspondence_text(uuid,text) to authenticated;

commit;
