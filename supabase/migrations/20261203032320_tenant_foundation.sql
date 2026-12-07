-- Expand-only foundation. Does not activate multi-tenant legacy commerce.
-- Reconcile hosted/local migration history before applying to production.
begin;
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  name text not null check (length(trim(name)) between 1 and 120),
  status text not null default 'setup' check (status in ('setup','active','suspended')),
  created_at timestamptz not null default now()
);
create table public.organization_settings (
  organization_id uuid primary key references public.organizations(id),
  display_name text not null check (length(trim(display_name)) between 1 and 120),
  currency text not null default 'EGP' check (currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'UTC',
  language text not null default 'en' check (language in ('ar','en')),
  public_site_url text check (public_site_url is null or (length(public_site_url)<=500 and public_site_url ~ '^https://[^/[:space:]]+')),
  logo_url text check (logo_url is null or (length(logo_url)<=1000 and logo_url ~ '^https://[^/[:space:]]+')),
  primary_color text not null default '#722F37' check(primary_color ~ '^#[0-9a-fA-F]{6}$'),
  stock_policy text not null default 'strict' check(stock_policy in ('strict','warning')),
  reserve_on_acceptance boolean not null default true,
  auto_availability boolean not null default false,
  count_frequency text not null default 'monthly' check(count_frequency in ('daily','weekly','monthly','manual')),
  notifications_enabled boolean not null default true,
  version bigint not null default 1 check(version>0),
  updated_at timestamptz not null default now()
);
-- Mapping preserves existing branch IDs and leaves the legacy public menu unchanged.
create table public.organization_branches (
  organization_id uuid not null references public.organizations(id),
  branch_id uuid not null unique references public.branches(id),
  active boolean not null default true,
  primary key(organization_id,branch_id)
);
create table public.organization_memberships (
  organization_id uuid not null references public.organizations(id),
  user_id uuid not null references auth.users(id),
  role text not null check(role in ('owner','manager','inventory_manager','cashier','kitchen')),
  active boolean not null default true,
  must_change_password boolean not null default false,
  all_branches boolean not null default false,
  created_at timestamptz not null default now(),
  primary key(organization_id,user_id),
  check(role<>'owner' or all_branches)
);
create index organization_memberships_user on public.organization_memberships(user_id,organization_id) where active;
create table public.membership_branches (
  organization_id uuid not null,
  user_id uuid not null,
  branch_id uuid not null,
  primary key(organization_id,user_id,branch_id),
  foreign key(organization_id,user_id) references public.organization_memberships(organization_id,user_id),
  foreign key(organization_id,branch_id) references public.organization_branches(organization_id,branch_id)
);
create index membership_branches_branch on public.membership_branches(organization_id,branch_id);
create table public.feature_entitlements (
  organization_id uuid not null references public.organizations(id),
  feature text not null check(feature in ('inventory','procurement','recipes','stock_counts','expenses','advanced_reports')),
  enabled boolean not null default false,
  valid_until timestamptz,
  primary key(organization_id,feature)
);
create table public.organization_audit_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id),
  actor_id uuid not null references auth.users(id),
  event text not null,
  before_value jsonb,
  after_value jsonb,
  created_at timestamptz not null default now()
);
create index organization_audit_recent on public.organization_audit_events(organization_id,created_at desc,id desc);
create table private.organization_role_permissions (
  role text not null,
  permission text not null,
  primary key(role,permission)
);
create table private.legacy_organization (
  singleton boolean primary key default true check(singleton),
  organization_id uuid not null unique references public.organizations(id)
);
alter table private.organization_role_permissions enable row level security;
alter table private.legacy_organization enable row level security;
revoke all on private.organization_role_permissions,private.legacy_organization from public,anon,authenticated;

insert into private.organization_role_permissions(role,permission)
select role,permission from unnest(array['owner','manager','inventory_manager','cashier','kitchen']) role
cross join unnest(array['organization.read','availability.read']) permission;
insert into private.organization_role_permissions(role,permission)
select role,permission from unnest(array['owner','manager','inventory_manager']) role
cross join unnest(array['inventory.read','inventory.manage','vendors.manage','purchases.receive','waste.record','counts.enter']) permission;
insert into private.organization_role_permissions(role,permission)
select role,permission from unnest(array['owner','manager']) role
cross join unnest(array['reports.read','expenses.manage','counts.approve','inventory.adjust','recipes.manage','members.read']) permission;
insert into private.organization_role_permissions values
('owner','settings.manage'),('owner','members.manage'),('owner','payment.verify'),('owner','audit.read');

-- Private lookup bypasses RLS only to inspect server-owned membership/session.
-- No role or user identifier is accepted from the caller.
create function private.organization_can(p_org uuid,p_permission text,p_branch uuid default null)
returns boolean language sql stable security definer set search_path='' as $$
 select (select auth.uid()) is not null and exists (
  select 1 from public.organization_memberships m
  join public.organizations o on o.id=m.organization_id and o.status='active'
  join private.organization_role_permissions rp on rp.role=m.role and rp.permission=p_permission
  join auth.sessions s on s.user_id=m.user_id and s.id=case
   when ((select auth.jwt())->>'session_id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
   then ((select auth.jwt())->>'session_id')::uuid end
  where m.organization_id=p_org and m.user_id=(select auth.uid()) and m.active and not m.must_change_password
  and (s.not_after is null or s.not_after>now())
  and (not exists(select 1 from private.legacy_organization l where l.organization_id=m.organization_id)
   or exists(select 1 from public.staff_roles r where r.user_id=m.user_id and r.active and not r.must_change_password
    and (case when r.role='founder' then 'owner' else r.role end)=m.role))
  and (p_branch is null or exists (
   select 1 from public.organization_branches b
   where b.organization_id=m.organization_id and b.branch_id=p_branch and b.active
   and (m.all_branches or exists(select 1 from public.membership_branches mb
    where mb.organization_id=m.organization_id and mb.user_id=m.user_id and mb.branch_id=p_branch))
  ))
 )
$$;
revoke all on function private.organization_can(uuid,text,uuid) from public,anon,authenticated;
grant execute on function private.organization_can(uuid,text,uuid) to authenticated;

do $$ declare t text; begin
 foreach t in array array['organizations','organization_settings','organization_branches','organization_memberships','membership_branches','feature_entitlements','organization_audit_events'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
 end loop;
end $$;
create policy organization_read on public.organizations for select to authenticated
 using(private.organization_can(id,'organization.read'));
create policy settings_read on public.organization_settings for select to authenticated
 using(private.organization_can(organization_id,'organization.read'));
create policy branches_read on public.organization_branches for select to authenticated
 using(private.organization_can(organization_id,'organization.read',branch_id));
create policy memberships_read on public.organization_memberships for select to authenticated
 using(private.organization_can(organization_id,'organization.read') and
 (user_id=(select auth.uid()) or private.organization_can(organization_id,'members.read')));
create policy branch_grants_read on public.membership_branches for select to authenticated
 using(private.organization_can(organization_id,'organization.read',branch_id) and
 (user_id=(select auth.uid()) or private.organization_can(organization_id,'members.read')));
create policy entitlements_read on public.feature_entitlements for select to authenticated
 using(private.organization_can(organization_id,'organization.read'));
create policy audit_read on public.organization_audit_events for select to authenticated
 using(private.organization_can(organization_id,'audit.read'));

create function private.organization_settings_update(p_org uuid,p_version bigint,p_patch jsonb)
returns public.organization_settings language plpgsql security definer set search_path='' as $$
declare old_row public.organization_settings; updated public.organization_settings; candidate public.organization_settings;
begin
 if not private.organization_can(p_org,'settings.manage') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p_version is null or p_version<1 or jsonb_typeof(p_patch) is distinct from 'object' or p_patch='{}'::jsonb then raise exception 'INVALID_SETTINGS'; end if;
 if exists(select 1 from jsonb_object_keys(p_patch) k where k not in
 ('display_name','currency','timezone','language','public_site_url','logo_url','primary_color','stock_policy','reserve_on_acceptance','auto_availability','count_frequency','notifications_enabled')) then raise exception 'INVALID_SETTINGS'; end if;
 select * into old_row from public.organization_settings where organization_id=p_org for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if old_row.version<>p_version then raise exception 'VERSION_CONFLICT'; end if;
 candidate=jsonb_populate_record(old_row,p_patch);
 if not exists(select 1 from pg_catalog.pg_timezone_names where name=candidate.timezone) then raise exception 'INVALID_TIMEZONE'; end if;
 -- Legacy commerce still uses its existing currency/timezone. Do not imply that
 -- editing a foundation setting has migrated historic money or branch clocks.
 if exists(select 1 from private.legacy_organization where organization_id=p_org)
 and (candidate.currency<>old_row.currency or candidate.timezone<>old_row.timezone) then raise exception 'LEGACY_COMMERCE_CONFIGURATION_LOCKED'; end if;
 update public.organization_settings set display_name=candidate.display_name,currency=candidate.currency,
 timezone=candidate.timezone,language=candidate.language,public_site_url=candidate.public_site_url,
 logo_url=candidate.logo_url,primary_color=candidate.primary_color,stock_policy=candidate.stock_policy,
 reserve_on_acceptance=candidate.reserve_on_acceptance,auto_availability=candidate.auto_availability,
 count_frequency=candidate.count_frequency,notifications_enabled=candidate.notifications_enabled,
 version=version+1,updated_at=now() where organization_id=p_org returning * into updated;
 insert into public.organization_audit_events(organization_id,actor_id,event,before_value,after_value)
 values(p_org,auth.uid(),'settings.updated',to_jsonb(old_row),to_jsonb(updated));
 return updated;
end $$;
revoke all on function private.organization_settings_update(uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function private.organization_settings_update(uuid,bigint,jsonb) to authenticated;
create function public.organization_settings_update(p_org uuid,p_version bigint,p_patch jsonb)
returns public.organization_settings language sql security invoker set search_path='' as $$
 select private.organization_settings_update(p_org,p_version,p_patch)
$$;
revoke all on function public.organization_settings_update(uuid,bigint,jsonb) from public,anon;
grant execute on function public.organization_settings_update(uuid,bigint,jsonb) to authenticated;

-- Membership bootstrap is data migration, not a generic Bareeq business rule.
do $$ declare org uuid; begin
 insert into public.organizations(slug,name,status) values('bareeq','Bareeq','active') returning id into org;
 insert into private.legacy_organization(organization_id) values(org);
 insert into public.organization_settings(organization_id,display_name,currency,timezone,language,public_site_url)
 values(org,'Bareeq','EGP','Africa/Cairo','ar','https://basmalaayman4.github.io/bareeq-coffee/');
 insert into public.organization_branches(organization_id,branch_id,active) select org,id,active from public.branches;
 insert into public.organization_memberships(organization_id,user_id,role,active,must_change_password,all_branches)
 select org,user_id,case when role='founder' then 'owner' else role end,active,false,true from public.staff_roles;
 insert into public.feature_entitlements(organization_id,feature)
 select org,unnest(array['inventory','procurement','recipes','stock_counts','expenses','advanced_reports']);
end $$;
commit;
