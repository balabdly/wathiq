-- Disposable local CI fixture only. Never apply to a hosted project.
create table public.tenants(id uuid primary key);
create table public.employees(id bigint primary key, tenant_id uuid not null references public.tenants(id), role text, is_tenant_owner boolean not null default false, is_active boolean not null default true, permissions jsonb not null default '[]');
create table public.projects(id bigint primary key, tenant_id uuid not null references public.tenants(id), name text);
alter table public.tenants enable row level security;
alter table public.employees enable row level security;
alter table public.projects enable row level security;
grant select on public.projects to authenticated;
create policy fixture_projects_read on public.projects for select to authenticated using(tenant_id::text=auth.jwt()->'app_metadata'->>'tenant_id');
create function public.wathiq_current_employee_id(p_tenant uuid)
returns bigint language sql stable security definer set search_path='' as $$
 select e.id from public.employees e
 where auth.uid() is not null and e.tenant_id=p_tenant and e.is_active
 and e.tenant_id::text=auth.jwt()->'app_metadata'->>'tenant_id'
 and e.id::text=auth.jwt()->'app_metadata'->>'employee_id'
$$;
revoke all on function public.wathiq_current_employee_id(uuid) from public,anon;
grant execute on function public.wathiq_current_employee_id(uuid) to authenticated;
insert into public.tenants values ('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002');
insert into public.employees(id,tenant_id,role,is_tenant_owner,permissions) values
(101,'10000000-0000-4000-8000-000000000001','test',false,'["documents_edit","documents_restricted","projects_view"]'),
(102,'10000000-0000-4000-8000-000000000001','test',false,'["documents_edit","documents_approve","documents_restricted"]'),
(103,'10000000-0000-4000-8000-000000000002','test',false,'["documents_edit","documents_restricted","projects_view"]'),
(104,'10000000-0000-4000-8000-000000000001','test',false,'["documents_view"]');
insert into public.projects values(201,'10000000-0000-4000-8000-000000000001','Synthetic project A'),(202,'10000000-0000-4000-8000-000000000002','Synthetic project B');
