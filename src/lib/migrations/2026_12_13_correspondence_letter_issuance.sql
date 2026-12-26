begin;

create table public.document_letter_settings (
  tenant_id uuid primary key references public.tenants(id),
  signer_id bigint,
  signer_title text,
  use_signature boolean not null default false,
  use_stamp boolean not null default false,
  signature_png text,
  stamp_png text
);
alter table public.document_letter_settings enable row level security;
revoke all on public.document_letter_settings from public,anon,authenticated;

create table public.document_letter_bodies (
  tenant_id uuid not null,
  record_id bigint primary key,
  body text not null check (length(btrim(body)) between 1 and 12000),
  issued_style jsonb,
  issued_by bigint,
  issued_at timestamptz,
  foreign key (tenant_id,record_id) references public.document_records(tenant_id,id)
);
alter table public.document_letter_bodies enable row level security;
revoke all on public.document_letter_bodies from public,anon,authenticated;

create function public.wathiq_document_letter_admin(p_tenant uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(select 1 from public.employees e where e.tenant_id=p_tenant
    and e.id=public.wathiq_current_employee_id(p_tenant) and (e.is_tenant_owner or e.role='مدير عام'))
$$;

-- Logos are public branding. The private signing artwork lives in the table above.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('company-assets','company-assets',true,2097152,array['image/png','image/jpeg','image/webp'])
on conflict(id) do nothing;

create function public.wathiq_can_upload_company_logo(p_name text)
returns boolean language plpgsql stable security definer set search_path=''
as $$
declare parts text[]:=string_to_array(p_name,'/');
begin
  if cardinality(parts) is distinct from 3 or parts[1]<>'logos'
    or parts[3] !~ '^logo-[0-9a-f-]{36}\.(png|jpg|webp)$' then return false; end if;
  return public.wathiq_document_letter_admin(parts[2]::uuid);
exception when invalid_text_representation then return false;
end;
$$;
revoke all on function public.wathiq_can_upload_company_logo(text) from public,anon,authenticated;
grant execute on function public.wathiq_can_upload_company_logo(text) to authenticated;
create policy company_logo_insert on storage.objects for insert to authenticated
  with check (bucket_id='company-assets' and public.wathiq_can_upload_company_logo(name));
create policy company_logo_insert_guard on storage.objects as restrictive for insert to authenticated
  with check (bucket_id<>'company-assets' or public.wathiq_can_upload_company_logo(name));
create policy company_logo_no_anon_insert on storage.objects as restrictive for insert to anon
  with check (bucket_id<>'company-assets');
create policy company_logo_immutable_update on storage.objects as restrictive for update to anon,authenticated
  using (bucket_id<>'company-assets') with check (bucket_id<>'company-assets');
create policy company_logo_immutable_delete on storage.objects as restrictive for delete to anon,authenticated
  using (bucket_id<>'company-assets');

create function public.wathiq_document_letter_setup(p_tenant uuid,p_changes jsonb default null)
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
      from (values ('outgoing','OUT',1),('incoming','INC',2),('internal','MEM',3),('legal','DOC',4))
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

create function public.wathiq_create_outgoing_letter(p_tenant uuid,p_request uuid,p_subject text,p_counterparty text,
  p_reference text,p_date date,p_due date,p_confidentiality text,p_body text)
returns bigint language plpgsql security definer set search_path=''
as $$
declare v_id bigint;
begin
  if length(btrim(p_body)) not between 1 and 12000 or p_body is null then
    raise exception 'Letter text required' using errcode='23514';
  end if;
  v_id := public.wathiq_document_create(p_tenant,p_request,'outgoing',p_subject,'letter',p_counterparty,
    p_reference,p_date,null,p_due,p_confidentiality);
  perform 1 from public.document_records r where r.id=v_id and r.tenant_id=p_tenant
    and r.kind='outgoing' and r.channel='letter' and r.workflow_status='draft' for update;
  if not found then
    if exists (select 1 from public.document_letter_bodies b where b.record_id=v_id and b.tenant_id=p_tenant)
    then return v_id; end if;
    raise insufficient_privilege;
  end if;
  insert into public.document_letter_bodies(tenant_id,record_id,body)
    values(p_tenant,v_id,btrim(p_body)) on conflict(record_id) do nothing;
  return v_id;
end;
$$;

create function public.wathiq_update_outgoing_letter(p_tenant uuid,p_record bigint,p_body text)
returns void language plpgsql security definer set search_path=''
as $$
declare r public.document_records;
begin
  select * into r from public.document_records d where d.id=p_record and d.tenant_id=p_tenant for update;
  if not found or r.kind<>'outgoing' or r.channel<>'letter' or r.workflow_status<>'draft'
    or public.wathiq_document_access(p_tenant,r.confidentiality='restricted') is distinct from 'edit'
  then raise insufficient_privilege; end if;
  insert into public.document_letter_bodies as b(tenant_id,record_id,body)
    values(p_tenant,p_record,btrim(p_body)) on conflict(record_id) do update set body=excluded.body where b.issued_at is null;
end;
$$;

create function public.wathiq_document_letter_style(p_tenant uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select jsonb_build_object('name',t.name,'logo',t.logo_url,'print',coalesce(to_jsonb(t)->'print_settings','{}'::jsonb),
    'cr',to_jsonb(t)->>'cr_number','phone',to_jsonb(t)->>'phone','address',to_jsonb(t)->>'address')
  from public.tenants t where t.id=p_tenant
$$;

create function public.wathiq_document_letter_read(p_tenant uuid,p_record bigint)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare r public.document_records; b public.document_letter_bodies;
begin
  select * into r from public.document_records d where d.id=p_record and d.tenant_id=p_tenant;
  if not found or r.kind<>'outgoing' or r.channel<>'letter'
    or public.wathiq_document_access(p_tenant,r.confidentiality='restricted') is null
  then raise insufficient_privilege; end if;
  select * into b from public.document_letter_bodies d where d.record_id=r.id;
  return jsonb_build_object('body',b.body,'style',coalesce(b.issued_style,public.wathiq_document_letter_style(p_tenant)),
    'issued_at',b.issued_at,'reference',r.internal_reference,'status',r.workflow_status);
end;
$$;

create function public.wathiq_document_snapshot_letter()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
  cfg public.document_letter_settings;
  v_style jsonb;
  v_actor bigint;
  v_name text;
  v_signature boolean;
  v_stamp boolean;
begin
  if new.workflow_status<>'numbered' or old.workflow_status='numbered' or new.kind<>'outgoing'
    or not exists(select 1 from public.document_letter_bodies d where d.record_id=new.id) then return new; end if;
  v_actor := public.wathiq_current_employee_id(new.tenant_id);
  if v_actor is null then raise insufficient_privilege; end if;
  select * into cfg from public.document_letter_settings where tenant_id=new.tenant_id for share;
  v_style := public.wathiq_document_letter_style(new.tenant_id);
  v_signature := coalesce(cfg.use_signature,false);
  v_stamp := coalesce(cfg.use_stamp,false);
  if (v_signature or v_stamp) and (cfg.signer_id is distinct from v_actor
    or (v_signature and cfg.signature_png is null) or (v_stamp and cfg.stamp_png is null)) then
    raise exception 'Configured letter signatory and marks required' using errcode='42501';
  end if;
  select e.name into v_name from public.employees e where e.id=v_actor and e.tenant_id=new.tenant_id;
  update public.document_letter_bodies d set issued_at=now(),issued_by=v_actor,issued_style=v_style||jsonb_build_object(
    'signer',v_name,'signer_title',cfg.signer_title,
    'signature',case when v_signature then cfg.signature_png end,
    'stamp',case when v_stamp then cfg.stamp_png end)
  where d.record_id=new.id and d.issued_at is null;
  return new;
end;
$$;
create trigger document_letter_snapshot before update of workflow_status on public.document_records
for each row execute function public.wathiq_document_snapshot_letter();

create table public.document_ai_usage (
  tenant_id uuid not null, actor_id bigint not null, hour_bucket timestamptz not null,
  requests integer not null, primary key(tenant_id,actor_id,hour_bucket)
);
alter table public.document_ai_usage enable row level security;
revoke all on public.document_ai_usage from public,anon,authenticated;

create function public.wathiq_consume_document_ai(p_tenant uuid,p_restricted boolean)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_actor bigint:= public.wathiq_current_employee_id(p_tenant); n integer;
begin
  if v_actor is null or public.wathiq_document_access(p_tenant,coalesce(p_restricted,true)) is distinct from 'edit'
  then raise insufficient_privilege; end if;
  delete from public.document_ai_usage where tenant_id=p_tenant and actor_id=v_actor and hour_bucket<now()-interval '1 day';
  insert into public.document_ai_usage as u(tenant_id,actor_id,hour_bucket,requests)
  values(p_tenant,v_actor,date_trunc('hour',now()),1)
  on conflict(tenant_id,actor_id,hour_bucket) do update set requests=u.requests+1 where u.requests<12
  returning requests into n;
  return n is not null;
end;
$$;

revoke all on function public.wathiq_document_letter_admin(uuid),public.wathiq_document_letter_style(uuid),
  public.wathiq_document_snapshot_letter(),public.wathiq_document_letter_setup(uuid,jsonb),
  public.wathiq_create_outgoing_letter(uuid,uuid,text,text,text,date,date,text,text),
  public.wathiq_update_outgoing_letter(uuid,bigint,text),public.wathiq_document_letter_read(uuid,bigint),
  public.wathiq_consume_document_ai(uuid,boolean) from public,anon,authenticated;
grant execute on function public.wathiq_document_letter_setup(uuid,jsonb),
  public.wathiq_create_outgoing_letter(uuid,uuid,text,text,text,date,date,text,text),
  public.wathiq_update_outgoing_letter(uuid,bigint,text),public.wathiq_document_letter_read(uuid,bigint),
  public.wathiq_consume_document_ai(uuid,boolean) to authenticated;

commit;
