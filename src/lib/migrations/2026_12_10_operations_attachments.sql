begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('operations-attachments', 'operations-attachments', false, 15728640,
        array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do nothing;

create function public.wathiq_operations_attachment_access(p_path text, p_write boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_order public.operations_orders;
begin
  if p_path is null or p_path !~ '^[0-9]{1,18}/[0-9a-f-]{36}_[^/]+$' then return false; end if;
  if p_write then
    select * into v_order from public.operations_orders where id = split_part(p_path, '/', 1)::bigint for update;
  else
    select * into v_order from public.operations_orders where id = split_part(p_path, '/', 1)::bigint;
  end if;
  if not found then return false; end if;
  if p_write then
    return v_order.execution_status <> 'cancelled'
      and public.wathiq_operations_access(v_order.tenant_id) is not distinct from 'edit';
  end if;
  return public.wathiq_operations_access(v_order.tenant_id) is not null;
end;
$$;

revoke all on function public.wathiq_operations_attachment_access(text,boolean) from public, anon;
grant execute on function public.wathiq_operations_attachment_access(text,boolean) to authenticated;

create policy operations_attachment_read on storage.objects for select to authenticated
  using (bucket_id = 'operations-attachments' and public.wathiq_operations_attachment_access(name, false));
create policy operations_attachment_add on storage.objects for insert to authenticated
  with check (bucket_id = 'operations-attachments' and public.wathiq_operations_attachment_access(name, true));
create policy operations_attachment_remove on storage.objects for delete to authenticated
  using (bucket_id = 'operations-attachments' and public.wathiq_operations_attachment_access(name, true));

create function public.wathiq_operations_preserve_attachments()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'operations-attachments'
    and name like old.id::text || '/%') then
    raise exception 'Remove attachments before deleting the order' using errcode = '22023';
  end if;
  return old;
end;
$$;
revoke all on function public.wathiq_operations_preserve_attachments() from public, anon, authenticated;
create trigger operations_orders_preserve_attachments before delete on public.operations_orders
  for each row execute function public.wathiq_operations_preserve_attachments();

commit;
