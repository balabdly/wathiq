begin;
-- Private original-file storage foundation. A trusted malware scanner must be
-- integrated and exercised before enabling uploads in production.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('document-originals','document-originals',false,15728640,
array['application/pdf','image/jpeg','image/png','message/rfc822',
'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict(id) do nothing;

create table public.document_attachments (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null,
 record_id bigint not null,
 original_name text not null check(length(btrim(original_name)) between 1 and 240 and original_name !~ '[[:cntrl:]/]'),
 content_type text not null check(content_type in ('application/pdf','image/jpeg','image/png','message/rfc822',
'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')),
 expected_bytes integer not null check(expected_bytes between 1 and 15728640),
 object_path text not null unique,
 created_by bigint not null,
 created_at timestamptz not null default now(),
 scan_status text not null default 'pending' check(scan_status in ('pending','clean','rejected')),
 verified_sha256 text check(verified_sha256 ~ '^[a-f0-9]{64}$'),
 scanned_at timestamptz,
 foreign key(tenant_id,record_id) references public.document_records(tenant_id,id),
 check((scan_status='pending' and scanned_at is null and verified_sha256 is null) or
 (scan_status='clean' and scanned_at is not null and verified_sha256 is not null) or
 (scan_status='rejected' and scanned_at is not null and verified_sha256 is null))
);
create index document_attachments_record_idx on public.document_attachments(tenant_id,record_id);
alter table public.document_attachments enable row level security;
revoke all on public.document_attachments from public,anon,authenticated;
grant select on public.document_attachments to authenticated;
create policy document_attachment_metadata_read on public.document_attachments for select to authenticated
using(exists(select 1 from public.document_records r where r.id=document_attachments.record_id and r.tenant_id=document_attachments.tenant_id));

create function public.wathiq_document_reserve_attachment(p_tenant uuid,p_record bigint,p_name text,p_mime text,p_bytes integer)
returns text language plpgsql security definer set search_path='' as $$
declare a bigint:=public.wathiq_current_employee_id(p_tenant); r public.document_records; p text;
begin
 if auth.uid() is null or a is null then raise exception 'Access denied' using errcode='42501'; end if;
 select * into r from public.document_records where tenant_id=p_tenant and id=p_record for update;
 if not found or public.wathiq_document_access(p_tenant,r.confidentiality='restricted') is distinct from 'edit'
 or r.workflow_status not in ('registered','draft') then raise exception 'Record unavailable for attachments' using errcode='42501'; end if;
 if (select count(*) from public.document_attachments where tenant_id=p_tenant and record_id=p_record)>=20 then
 raise exception 'Attachment limit reached' using errcode='22023'; end if;
 p:=p_tenant::text||'/'||p_record::text||'/'||gen_random_uuid()::text;
 insert into public.document_attachments(tenant_id,record_id,original_name,content_type,expected_bytes,object_path,created_by)
 values(p_tenant,p_record,p_name,p_mime,p_bytes,p,a);
 return p;
end;
$$;
revoke all on function public.wathiq_document_reserve_attachment(uuid,bigint,text,text,integer) from public,anon;
grant execute on function public.wathiq_document_reserve_attachment(uuid,bigint,text,text,integer) to authenticated;

create function public.wathiq_document_object_access(p_path text,p_upload boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.document_attachments a join public.document_records r
 on r.id=a.record_id and r.tenant_id=a.tenant_id
 where auth.uid() is not null and a.object_path=p_path
 and case when p_upload then a.scan_status='pending' and a.created_by=public.wathiq_current_employee_id(a.tenant_id)
 and r.workflow_status in ('registered','draft') and public.wathiq_document_access(a.tenant_id,r.confidentiality='restricted')='edit'
 else a.scan_status='clean' and public.wathiq_document_access(a.tenant_id,r.confidentiality='restricted') is not null end)
$$;
revoke all on function public.wathiq_document_object_access(text,boolean) from public,anon;
grant execute on function public.wathiq_document_object_access(text,boolean) to authenticated;

create policy document_originals_upload on storage.objects for insert to authenticated
with check(bucket_id='document-originals' and public.wathiq_document_object_access(name,true));
create policy document_originals_download on storage.objects for select to authenticated
using(bucket_id='document-originals' and public.wathiq_document_object_access(name,false));
-- Restrictive policies guard this bucket even if an older broad permissive
-- policy exists. Other buckets are not changed.
create policy document_originals_upload_guard on storage.objects as restrictive for insert to authenticated
with check(bucket_id<>'document-originals' or public.wathiq_document_object_access(name,true));
create policy document_originals_download_guard on storage.objects as restrictive for select to authenticated
using(bucket_id<>'document-originals' or public.wathiq_document_object_access(name,false));
create policy document_originals_no_update on storage.objects as restrictive for update to authenticated
using(bucket_id<>'document-originals') with check(bucket_id<>'document-originals');
create policy document_originals_no_delete on storage.objects as restrictive for delete to authenticated
using(bucket_id<>'document-originals');
create policy document_originals_anon_guard on storage.objects as restrictive for all to anon
using(bucket_id<>'document-originals') with check(bucket_id<>'document-originals');

-- Only the trusted service can report a scanner verdict. The scanner must
-- independently fetch original bytes, check actual file type and size, scan
-- for malware, and compute SHA-256. No browser-supplied checksum is trusted.
create function public.wathiq_document_scan_result(p_id uuid,p_clean boolean,p_sha256 text)
returns void language plpgsql security definer set search_path='' as $$
declare a public.document_attachments;
begin
 select * into a from public.document_attachments where id=p_id for update;
 if not found or a.scan_status<>'pending' or p_clean is null then raise exception 'Invalid scan result' using errcode='22023'; end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='document-originals' and o.name=a.object_path)
 then raise exception 'Original missing' using errcode='22023'; end if;
 if p_clean and (p_sha256 is null or p_sha256 !~ '^[a-f0-9]{64}$') then raise exception 'Invalid verified hash' using errcode='22023'; end if;
 update public.document_attachments set scan_status=case when p_clean then 'clean' else 'rejected' end,
 verified_sha256=case when p_clean then p_sha256 else null end, scanned_at=now() where id=p_id;
end;
$$;
revoke all on function public.wathiq_document_scan_result(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.wathiq_document_scan_result(uuid,boolean,text) to service_role;

-- Prevent submission of an outgoing record until at least one clean original
-- exists, and no pending/rejected files are attached.
create function public.wathiq_document_guard_submission()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='outgoing' and new.workflow_status='submitted' and old.workflow_status='draft' then
 if not exists(select 1 from public.document_attachments a where a.tenant_id=new.tenant_id and a.record_id=new.id and a.scan_status='clean')
 or exists(select 1 from public.document_attachments a where a.tenant_id=new.tenant_id and a.record_id=new.id and a.scan_status<>'clean') then
 raise exception 'A verified original and no unverified attachments are required' using errcode='23514'; end if;
 end if;
 return new;
end;
$$;
revoke all on function public.wathiq_document_guard_submission() from public,anon,authenticated;
create trigger document_guard_submission before update of workflow_status on public.document_records
for each row execute function public.wathiq_document_guard_submission();
commit;
