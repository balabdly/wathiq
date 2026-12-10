begin;
-- Mail accounts belong to one employee within one tenant. No administrator mailbox inheritance.
create table public.mail_accounts(
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id),
 employee_id bigint not null references public.employees(id),
 provider text not null check(provider in ('google','microsoft')),
 provider_subject text not null check(length(provider_subject) between 1 and 512),
 email text not null check(length(email) between 3 and 320),
 token_ciphertext text not null,
 revision uuid not null default gen_random_uuid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(tenant_id,employee_id,provider,provider_subject)
);
create index mail_accounts_owner_idx on public.mail_accounts(tenant_id,employee_id);
create table public.mail_oauth_states(
 state_hash text primary key check(state_hash ~ '^[0-9a-f]{64}$'),
 tenant_id uuid not null references public.tenants(id),
 employee_id bigint not null references public.employees(id),
 provider text not null check(provider in ('google','microsoft')),
 verifier_ciphertext text not null,
 expires_at timestamptz not null
);
create index mail_oauth_states_expiry_idx on public.mail_oauth_states(expires_at);
alter table public.mail_accounts enable row level security;
alter table public.mail_oauth_states enable row level security;
revoke all on public.mail_accounts,public.mail_oauth_states from public,anon,authenticated;
grant select,insert,update,delete on public.mail_accounts,public.mail_oauth_states to service_role;
commit;
