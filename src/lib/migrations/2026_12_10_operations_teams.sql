begin;

create table public.operations_teams (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id),
  name text not null check (length(btrim(name)) between 1 and 150),
  fixed_amount numeric(18,2) not null check (fixed_amount > 0 and fixed_amount <> 'NaN'::numeric),
  created_by bigint not null,
  created_at timestamptz not null default now()
);
create unique index operations_team_name_idx on public.operations_teams(tenant_id, lower(name));
create table public.operations_team_assignments (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.operations_teams(id),
  tenant_id uuid not null references public.tenants(id),
  employee_id bigint references public.hr_employees(id),
  vehicle_id bigint references public.fleet_units(id),
  starts_on date not null,
  ends_on date check (ends_on >= starts_on),
  check (num_nonnulls(employee_id, vehicle_id) = 1)
);
create index operations_team_assignments_lookup on public.operations_team_assignments(team_id, starts_on);
alter table public.operations_teams enable row level security;
alter table public.operations_team_assignments enable row level security;
revoke all on public.operations_teams, public.operations_team_assignments from public, anon, authenticated;
grant select on public.operations_teams, public.operations_team_assignments to authenticated;
create policy operations_teams_read on public.operations_teams for select to authenticated
  using (public.wathiq_operations_access(tenant_id) is not null);
create policy operations_team_assignments_read on public.operations_team_assignments for select to authenticated
  using (public.wathiq_operations_access(tenant_id) is not null);

alter table public.operations_orders add column team_id bigint references public.operations_teams(id),
  add column period_start date, add column period_end date,
  add column fixed_period_amount numeric(18,2),
  add check ((team_id is null and period_start is null and period_end is null and fixed_period_amount is null)
    or (team_id is not null and period_start is not null and period_end >= period_start
      and period_end is not null and fixed_period_amount > 0 and fixed_period_amount is not null));

create function public.wathiq_operations_team_options(p_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if public.wathiq_operations_access(p_tenant) is null then
    raise exception 'Operations permission required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'employees', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'label', name) order by name)
      from public.hr_employees where tenant_id = p_tenant), '[]'::jsonb),
    'vehicles', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'label', fleet_no || ' · ' || name) order by fleet_no)
      from public.fleet_units where tenant_id = p_tenant), '[]'::jsonb)
  );
end;
$$;

create function public.wathiq_operations_team_change(p_tenant uuid, p_action text, p_team bigint, p_data jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_actor bigint := public.wathiq_current_employee_id(p_tenant);
  v_team public.operations_teams;
  v_employee bigint;
  v_vehicle bigint;
  v_start date;
  v_end date;
begin
  if public.wathiq_operations_access(p_tenant) is distinct from 'edit' then
    raise exception 'Operations edit required' using errcode = '42501';
  end if;
  if p_action = 'create' then
    insert into public.operations_teams(tenant_id, name, fixed_amount, created_by)
      values(p_tenant, btrim(p_data->>'name'), (p_data->>'amount')::numeric, v_actor) returning id into v_id;
    return v_id;
  end if;

  select * into v_team from public.operations_teams where id = p_team and tenant_id = p_tenant for update;
  if not found then raise exception 'Team unavailable' using errcode = '42501'; end if;

  if p_action = 'assign' then
    v_employee := nullif(p_data->>'employee', '')::bigint;
    v_vehicle := nullif(p_data->>'vehicle', '')::bigint;
    v_start := (p_data->>'start')::date;
    v_end := nullif(p_data->>'end','')::date;
    if v_employee is not null and not exists (select 1 from public.hr_employees where id = v_employee and tenant_id = p_tenant)
      then raise exception 'Invalid employee' using errcode = '22023'; end if;
    if v_vehicle is not null and not exists (select 1 from public.fleet_units where id = v_vehicle and tenant_id = p_tenant)
      then raise exception 'Invalid vehicle' using errcode = '22023'; end if;
    if exists(select 1 from public.operations_team_assignments
      where team_id = p_team and (employee_id = v_employee or vehicle_id = v_vehicle)
      and daterange(starts_on, ends_on, '[]') && daterange(v_start, v_end, '[]'))
    then raise exception 'Overlapping assignment' using errcode = '22023'; end if;
    insert into public.operations_team_assignments(team_id, tenant_id, employee_id, vehicle_id, starts_on, ends_on)
      values(p_team, p_tenant, v_employee, v_vehicle, v_start, v_end) returning id into v_id;
  elsif p_action = 'end_assignment' then
    update public.operations_team_assignments set ends_on = (p_data->>'end')::date
      where team_id = p_team and tenant_id = p_tenant and id = (p_data->>'assignment')::bigint
        and (ends_on is null or (p_data->>'end')::date <= ends_on) returning id into v_id;
    if not found then raise exception 'Invalid assignment' using errcode = '22023'; end if;
  elsif p_action = 'link_period' then
    v_start := (p_data->>'start')::date;
    v_end := (p_data->>'end')::date;
    select id into v_id from public.operations_orders where id = (p_data->>'order')::bigint
      and tenant_id = p_tenant and work_type <> 'inspection' and execution_status <> 'cancelled'
      and claim_status = 'none'
      and (team_id is null or team_id = p_team) for update;
    if not found or v_start is null or v_end is null or v_end < v_start or v_end - v_start > 366 then
      raise exception 'Invalid work order or period' using errcode = '22023';
    end if;
    if exists(select 1 from public.operations_orders where team_id = p_team and id <> v_id
      and execution_status <> 'cancelled' and daterange(period_start, period_end, '[]') && daterange(v_start, v_end, '[]'))
    then raise exception 'Overlapping team period' using errcode = '22023'; end if;
    update public.operations_orders
      set team_id = p_team, period_start = v_start, period_end = v_end,
          fixed_period_amount = coalesce(fixed_period_amount, v_team.fixed_amount)
      where id = v_id;
    insert into public.operations_history(tenant_id,order_id,employee_id,auth_user_id,action,detail)
      values(p_tenant,v_id,v_actor,auth.uid(),'team_period',p_data || jsonb_build_object('team', p_team));
  else
    raise exception 'Invalid team action' using errcode = '22023';
  end if;
  return v_id;
end;
$$;

create function public.wathiq_operations_team_claim_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.team_id is not null and new.work_type = 'inspection' then
    raise exception 'Inspection cannot bill a fixed team period' using errcode = '22023';
  end if;
  if new.team_id is not null and new.claim_status = 'submitted' and new.claim_amount is distinct from new.fixed_period_amount then
    raise exception 'Claim must match the fixed team amount' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.wathiq_operations_team_claim_guard() from public, anon, authenticated;
create trigger operations_team_claim_guard before update on public.operations_orders
  for each row execute function public.wathiq_operations_team_claim_guard();

revoke all on function public.wathiq_operations_team_options(uuid),
  public.wathiq_operations_team_change(uuid,text,bigint,jsonb) from public, anon;
grant execute on function public.wathiq_operations_team_options(uuid),
  public.wathiq_operations_team_change(uuid,text,bigint,jsonb) to authenticated;

create function public.wathiq_operations_team_margin(p_tenant uuid, p_order bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_order public.operations_orders;
  v_payroll numeric;
  v_missing bigint;
  v_fleet numeric;
  v_direct numeric;
begin
  if public.wathiq_operations_finance_access(p_tenant) is distinct from true then
    raise exception 'Finance approval authority required' using errcode = '42501';
  end if;
  select * into v_order from public.operations_orders where id = p_order and tenant_id = p_tenant and team_id is not null;
  if not found then raise exception 'Team period unavailable' using errcode = '22023'; end if;

  with allocated_days as (
    select a.employee_id, d.day::date as work_date,
      (select count(*) from public.operations_team_assignments other
       where other.tenant_id = p_tenant and other.employee_id = a.employee_id
         and other.starts_on <= d.day::date and (other.ends_on is null or other.ends_on >= d.day::date)) as shares
    from public.operations_team_assignments a
    cross join lateral generate_series(greatest(a.starts_on, v_order.period_start)::timestamp,
      least(coalesce(a.ends_on, v_order.period_end), v_order.period_end)::timestamp, interval '1 day') d(day)
    where a.team_id = v_order.team_id and a.employee_id is not null
  )
  select coalesce(sum(p.gross_salary / extract(day from date_trunc('month', d.work_date) + interval '1 month - 1 day') / d.shares), 0),
    count(distinct (d.employee_id, date_trunc('month', d.work_date))) filter (where p.gross_salary is null)
    into v_payroll, v_missing
  from allocated_days d
  left join lateral (select gross_salary from public.hr_payroll
    where tenant_id = p_tenant and employee_id = d.employee_id
      and month = extract(month from d.work_date) and year = extract(year from d.work_date)
      and status in ('معتمد', 'مدفوع', 'approved', 'paid') order by id desc limit 1) p on true;

  with fleet_costs as (
    select unit_id, fill_date as cost_date, cost as amount from public.fleet_fuel_logs
      where tenant_id = p_tenant and fill_date between v_order.period_start and v_order.period_end
    union all
    select unit_id, (completed_at at time zone 'Asia/Riyadh')::date, total_cost from public.fleet_work_orders
      where tenant_id = p_tenant and status = 'مكتمل'
        and (completed_at at time zone 'Asia/Riyadh')::date between v_order.period_start and v_order.period_end
  )
  select coalesce(sum(c.amount / shares.count), 0) into v_fleet
  from fleet_costs c
  cross join lateral (select count(*) from public.operations_team_assignments a
    where a.tenant_id = p_tenant and a.vehicle_id = c.unit_id and a.starts_on <= c.cost_date
      and (a.ends_on is null or a.ends_on >= c.cost_date)) shares
  where exists (select 1 from public.operations_team_assignments a where a.team_id = v_order.team_id
    and a.vehicle_id = c.unit_id and a.starts_on <= c.cost_date and (a.ends_on is null or a.ends_on >= c.cost_date));

  select coalesce(sum(amount), 0) into v_direct from public.operations_costs where order_id = p_order;
  return jsonb_build_object('payroll', round(v_payroll, 2), 'fleet', round(v_fleet, 2), 'direct', v_direct,
    'missingPayrollMonths', v_missing, 'amount', v_order.fixed_period_amount,
    'margin', round(v_order.fixed_period_amount - v_payroll - v_fleet - v_direct, 2));
end;
$$;
revoke all on function public.wathiq_operations_team_margin(uuid,bigint) from public, anon;
grant execute on function public.wathiq_operations_team_margin(uuid,bigint) to authenticated;

commit;
