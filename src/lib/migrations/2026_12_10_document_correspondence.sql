-- Initial document/correspondence schema. Review and test on staging before applying.
begin;

create table public.document_records (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id),
  request_id uuid not null,
  kind text not null check (kind in ('legal','incoming','outgoing','internal')),
  subject text not null check (length(btrim(subject)) between 1 and 300),
  channel text check (channel in ('email','letter','portal','hand','internal')),
  counterparty text check (length(counterparty)<=300),
  external_reference text check (length(external_reference)<=200),
  record_date date not null,
  expires_on date,
  reply_due_on date,
  confidentiality text not null default 'restricted' check (confidentiality in ('normal','restricted')),
  created_by bigint not null,
  created_at timestamptz not null default now(),
  unique (tenant_id,request_id),
  unique (tenant_id,id),
  check (expires_on is null or (kind='legal' and expires_on>=record_date)),
  check (kind='legal' or channel is not null)
);
create index document_records_tenant_date_idx on public.document_records(tenant_id,record_date desc,id desc);

-- A record can be unlinked, or associated with several real projects.
-- No cascade deletion: a project or record cannot silently erase its correspondence links.
create table public.document_project_links (
  tenant_id uuid not null,
  record_id bigint not null,
  project_id bigint not null references public.projects(id),
  linked_by bigint not null,
  linked_at timestamptz not null default now(),
  primary key (tenant_id,record_id,project_id),
  foreign key (tenant_id,record_id) references public.document_records(tenant_id,id)
);
create index document_project_links_project_idx on public.document_project_links(tenant_id,project_id,record_id);

create table public.document_record_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  record_id bigint not null,
  actor_id bigint not null,
  action text not null check (action in ('created','project_linked','project_unlinked')),
  project_id bigint,
  happened_at timestamptz not null default now(),
  foreign key (tenant_id,record_id) references public.document_records(tenant_id,id)
);
create index document_record_events_record_idx on public.document_record_events(tenant_id,record_id,id);

-- Default deny. Existing tenant membership function is the identity source.
create function public.wathiq_document_access(p_tenant uuid, p_restricted boolean)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when e.is_tenant_owner or e.role='مدير عام' then 'edit'
    when p_restricted and not coalesce(e.permissions ? 'documents_restricted',false) then null
    when e.permissions ? 'documents_edit' then 'edit'
    when e.permissions ? 'documents_view' then 'view'
  end
  from public.employees e
  where auth.uid() is not null and e.tenant_id=p_tenant
    and e.id=public.wathiq_current_employee_id(p_tenant)
$$;
revoke all on function public.wathiq_document_access(uuid,boolean) from public,anon;
grant execute on function public.wathiq_document_access(uuid,boolean) to authenticated;

create function public.wathiq_document_project_access(p_tenant uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.employees e where auth.uid() is not null
    and e.tenant_id=p_tenant and e.id=public.wathiq_current_employee_id(p_tenant)
    and (e.is_tenant_owner or e.role='مدير عام' or e.permissions ?| array['projects_edit','projects_view']))
$$;
revoke all on function public.wathiq_document_project_access(uuid) from public,anon;
grant execute on function public.wathiq_document_project_access(uuid) to authenticated;

alter table public.document_records enable row level security;
alter table public.document_project_links enable row level security;
alter table public.document_record_events enable row level security;
revoke all on public.document_records,public.document_project_links,public.document_record_events from public,anon,authenticated;
grant select on public.document_records,public.document_project_links,public.document_record_events to authenticated;
create policy document_records_read on public.document_records for select to authenticated
  using (public.wathiq_document_access(tenant_id,confidentiality='restricted') is not null);
create policy document_links_read on public.document_project_links for select to authenticated
  using (exists (select 1 from public.document_records r where r.id=record_id and r.tenant_id=document_project_links.tenant_id)
    and public.wathiq_document_project_access(document_project_links.tenant_id)
    and exists (select 1 from public.projects p where p.id=document_project_links.project_id and p.tenant_id=document_project_links.tenant_id));
create policy document_events_read on public.document_record_events for select to authenticated
  using (exists (select 1 from public.document_records r where r.id=record_id and r.tenant_id=document_record_events.tenant_id)
    and (project_id is null or (public.wathiq_document_project_access(document_record_events.tenant_id) and exists (select 1 from public.projects p where p.id=document_record_events.project_id and p.tenant_id=document_record_events.tenant_id))));

-- Writes only via guarded functions, so identity and audit events cannot be forged.
create function public.wathiq_document_create(p_tenant uuid,p_request uuid,p_kind text,p_subject text,p_channel text,
  p_counterparty text,p_external_reference text,p_date date,p_expires date,p_reply_due date,p_confidentiality text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_actor bigint := public.wathiq_current_employee_id(p_tenant); v_id bigint;
begin
  if auth.uid() is null or v_actor is null
    or public.wathiq_document_access(p_tenant,p_confidentiality='restricted') is distinct from 'edit' then
    raise exception 'Document edit permission required' using errcode='42501';
  end if;
  insert into public.document_records(tenant_id,request_id,kind,subject,channel,counterparty,external_reference,record_date,expires_on,reply_due_on,confidentiality,created_by)
    values(p_tenant,p_request,p_kind,btrim(p_subject),p_channel,p_counterparty,p_external_reference,p_date,p_expires,p_reply_due,p_confidentiality,v_actor)
    on conflict(tenant_id,request_id) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.document_records where tenant_id=p_tenant and request_id=p_request and created_by=v_actor
      and public.wathiq_document_access(tenant_id,confidentiality='restricted')='edit';
    if v_id is null then raise exception 'Request unavailable' using errcode='42501'; end if;
    return v_id;
  end if;
  insert into public.document_record_events(tenant_id,record_id,actor_id,action) values(p_tenant,v_id,v_actor,'created');
  return v_id;
end;
$$;
revoke all on function public.wathiq_document_create(uuid,uuid,text,text,text,text,text,date,date,date,text) from public,anon;
grant execute on function public.wathiq_document_create(uuid,uuid,text,text,text,text,text,date,date,date,text) to authenticated;

create function public.wathiq_document_link_project(p_tenant uuid,p_record bigint,p_project bigint,p_link boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor bigint := public.wathiq_current_employee_id(p_tenant); v_record public.document_records; v_changed integer;
begin
  if auth.uid() is null or v_actor is null or p_link is null then raise exception 'Access denied' using errcode='42501'; end if;
  select * into v_record from public.document_records where tenant_id=p_tenant and id=p_record for update;
  if not found or public.wathiq_document_access(p_tenant,v_record.confidentiality='restricted') is distinct from 'edit' then
    raise exception 'Record unavailable' using errcode='42501';
  end if;
  if not exists(select 1 from public.projects where id=p_project and tenant_id=p_tenant) then
    raise exception 'Project unavailable' using errcode='42501';
  end if;
  -- Also require project module authority; record authority alone must not grant project access.
  if not exists(select 1 from public.employees e where e.tenant_id=p_tenant and e.id=v_actor
      and (e.is_tenant_owner or e.role='مدير عام' or e.permissions ?| array['projects_edit','projects_view'])) then
    raise exception 'Project permission required' using errcode='42501';
  end if;
  if p_link then
    insert into public.document_project_links(tenant_id,record_id,project_id,linked_by)
      values(p_tenant,p_record,p_project,v_actor) on conflict do nothing;
  else
    delete from public.document_project_links where tenant_id=p_tenant and record_id=p_record and project_id=p_project;
  end if;
  get diagnostics v_changed = row_count;
  if v_changed>0 then
    insert into public.document_record_events(tenant_id,record_id,actor_id,action,project_id)
      values(p_tenant,p_record,v_actor,case when p_link then 'project_linked' else 'project_unlinked' end,p_project);
  end if;
end;
$$;
revoke all on function public.wathiq_document_link_project(uuid,bigint,bigint,boolean) from public,anon;
grant execute on function public.wathiq_document_link_project(uuid,bigint,bigint,boolean) to authenticated;

commit;
