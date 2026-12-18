begin;

create table private.offline_counter_leases (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null,
 branch_id uuid not null,
 employee_id uuid not null,
 installation_id uuid not null,
 expires_at timestamptz not null,
 revoked_at timestamptz,
 closed_at timestamptz,
 foreign key (organization_id,branch_id) references public.organization_branches,
 foreign key (organization_id,employee_id) references public.organization_memberships
);
create unique index offline_counter_one_open_lease
 on private.offline_counter_leases(organization_id,branch_id) where closed_at is null;

create table private.offline_counter_allocations (
 lease_id uuid not null references private.offline_counter_leases,
 item_id uuid not null references public.inventory_items,
 quantity numeric(20,6) not null check(quantity>0),
 primary key (lease_id,item_id)
);

alter table private.offline_counter_leases enable row level security;
alter table private.offline_counter_allocations enable row level security;
revoke all on private.offline_counter_leases,private.offline_counter_allocations from public,anon,authenticated;

create function private.offline_counter_allocate(
 p_org uuid,p_branch uuid,p_employee uuid,p_installation uuid,p_minutes integer,p_items jsonb
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 lease uuid;
 entry record;
begin
 if not private.organization_can(p_org,'settings.manage',p_branch) then
  raise exception 'FORBIDDEN' using errcode='42501';
 end if;
 if p_installation is null or p_minutes is null or p_minutes not between 1 and 480 then
  raise exception 'INVALID_OFFLINE_LEASE';
 end if;
 if not exists(
  select 1 from public.organization_memberships m
  join public.branches b on b.id=p_branch and b.active
  where m.organization_id=p_org and m.user_id=p_employee and m.role='cashier'
  and m.active and not m.must_change_password
  and (m.all_branches or exists(
   select 1 from public.membership_branches a where a.organization_id=p_org and a.user_id=p_employee and a.branch_id=p_branch
  ))
  and (not exists(select 1 from private.legacy_organization l where l.organization_id=p_org)
   or exists(select 1 from public.staff_roles r where r.user_id=p_employee and r.role='cashier' and r.active and not r.must_change_password))
 ) then raise exception 'OFFLINE_EMPLOYEE_NOT_ELIGIBLE'; end if;
 if jsonb_typeof(p_items) is distinct from 'object' or p_items='{}'::jsonb
  or (select count(*) from jsonb_object_keys(p_items))>100
 then raise exception 'INVALID_OFFLINE_ALLOCATION'; end if;

 insert into private.offline_counter_leases(organization_id,branch_id,employee_id,installation_id,expires_at)
 values(p_org,p_branch,p_employee,p_installation,now()+make_interval(mins=>p_minutes)) returning id into lease;
 for entry in select key::uuid item_id,value from jsonb_each_text(p_items) order by key::uuid loop
  if entry.value is null or entry.value !~ '^[0-9]{1,14}(\.[0-9]{1,6})?$' or entry.value::numeric<=0 then
   raise exception 'INVALID_OFFLINE_ALLOCATION';
  end if;
  update public.stock_balances b set reserved_quantity=b.reserved_quantity+entry.value::numeric
  from public.inventory_items i
  where b.organization_id=p_org and b.branch_id=p_branch and b.item_id=entry.item_id
   and i.organization_id=p_org and i.id=b.item_id and i.active
   and (i.base_unit<>'piece' or entry.value::numeric=trunc(entry.value::numeric))
   and b.quantity-b.reserved_quantity>=entry.value::numeric;
  if not found then raise exception 'OFFLINE_ALLOCATION_UNAVAILABLE'; end if;
  insert into private.offline_counter_allocations values(lease,entry.item_id,entry.value::numeric);
 end loop;
 insert into public.organization_audit_events(organization_id,actor_id,event,after_value)
 values(p_org,auth.uid(),'offline_counter.allocated',jsonb_build_object('lease_id',lease,'branch_id',p_branch,'employee_id',p_employee,'items',p_items));
 return lease;
end $$;
revoke all on function private.offline_counter_allocate(uuid,uuid,uuid,uuid,integer,jsonb) from public,anon,authenticated;

-- These operations remain private until enrollment and settlement are available.
-- Revocation records the stop independently of the outstanding stock allocation.
create function private.offline_counter_revoke(p_org uuid,p_lease uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
 branch uuid;
begin
 select branch_id into branch from private.offline_counter_leases where id=p_lease and organization_id=p_org;
 if branch is null or not private.organization_can(p_org,'settings.manage',branch) then
  raise exception 'FORBIDDEN' using errcode='42501';
 end if;
 update private.offline_counter_leases set revoked_at=now()
 where id=p_lease and organization_id=p_org and revoked_at is null and closed_at is null;
 if found then
  insert into public.organization_audit_events(organization_id,actor_id,event,after_value)
  values(p_org,auth.uid(),'offline_counter.revoked',jsonb_build_object('lease_id',p_lease));
 end if;
end $$;
revoke all on function private.offline_counter_revoke(uuid,uuid) from public,anon,authenticated;

commit;
