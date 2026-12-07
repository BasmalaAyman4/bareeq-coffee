begin;
-- Extend the existing organization/branch mapping; never replace branch IDs.
create table public.branch_profiles (
 organization_id uuid not null, branch_id uuid not null,
 code text not null check(code ~ '^[A-Z0-9-]{1,40}$'),
 name_ar text not null check(length(trim(name_ar)) between 1 and 120),
 governorate text not null default '', area text not null default '',
 address text not null default '', phone text not null default '', business_hours text not null default '',
 delivery_enabled boolean not null default false, pickup_enabled boolean not null default true, dine_in_enabled boolean not null default true,
 version bigint not null default 1,
 primary key(organization_id,branch_id), unique(organization_id,code),
 foreign key(organization_id,branch_id) references public.organization_branches(organization_id,branch_id)
);
insert into public.branch_profiles(organization_id,branch_id,code,name_ar)
select ob.organization_id,ob.branch_id,'BR-'||upper(replace(ob.branch_id::text,'-','')),b.name
from public.organization_branches ob join public.branches b on b.id=ob.branch_id;
create table public.delivery_governorates (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 name_en text not null check(length(trim(name_en)) between 1 and 120),
 name_ar text not null check(length(trim(name_ar)) between 1 and 120),
 active boolean not null default true, version bigint not null default 1,
 unique(organization_id,id)
);
create unique index delivery_governorate_name on public.delivery_governorates(organization_id,lower(trim(name_en)));
create unique index delivery_governorate_ar on public.delivery_governorates(organization_id,lower(trim(name_ar)));
create table public.delivery_zones (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,
 governorate_id uuid not null, name_en text not null check(length(trim(name_en)) between 1 and 120),
 name_ar text not null check(length(trim(name_ar)) between 1 and 120),
 fee_minor bigint not null check(fee_minor between 0 and 1000000000),
 minimum_minor bigint not null default 0 check(minimum_minor between 0 and 1000000000),
 estimated_minutes integer check(estimated_minutes between 1 and 1440),
 notes text not null default '' check(length(notes)<=500), active boolean not null default true, version bigint not null default 1,
 unique(organization_id,id),
 foreign key(organization_id,governorate_id) references public.delivery_governorates(organization_id,id)
);
create unique index delivery_zone_en on public.delivery_zones(organization_id,governorate_id,lower(trim(name_en)));
create unique index delivery_zone_ar on public.delivery_zones(organization_id,governorate_id,lower(trim(name_ar)));
create table public.delivery_zone_branches (
 organization_id uuid not null, zone_id uuid not null, branch_id uuid not null,
 primary key(organization_id,zone_id,branch_id),
 foreign key(organization_id,zone_id) references public.delivery_zones(organization_id,id),
 foreign key(organization_id,branch_id) references public.organization_branches(organization_id,branch_id)
);
create index delivery_zone_branches_branch on public.delivery_zone_branches(organization_id,branch_id);
do $$ declare t text; begin
 foreach t in array array['branch_profiles','delivery_governorates','delivery_zones','delivery_zone_branches'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 end loop;
end $$;
-- Owner-only RPC returns historical (including inactive) branches and config.
create function private.operations_config(p_org uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.organization_can(p_org,'settings.manage') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 return jsonb_build_object(
 'branches',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('name_en',b.name,'active',ob.active and b.active) order by b.name)
 from public.branch_profiles p join public.organization_branches ob using(organization_id,branch_id) join public.branches b on b.id=p.branch_id where p.organization_id=p_org),'[]'),
 'governorates',coalesce((select jsonb_agg(to_jsonb(g) order by name_en) from public.delivery_governorates g where organization_id=p_org),'[]'),
 'zones',coalesce((select jsonb_agg(to_jsonb(z)||jsonb_build_object('branch_ids',coalesce((select jsonb_agg(branch_id order by branch_id) from public.delivery_zone_branches zb where zb.organization_id=p_org and zb.zone_id=z.id),'[]')) order by name_en) from public.delivery_zones z where organization_id=p_org),'[]'),
 'currency',(select currency from public.organization_settings where organization_id=p_org));
end $$;
revoke all on function private.operations_config(uuid) from public,anon,authenticated;
grant execute on function private.operations_config(uuid) to authenticated;
create function public.operations_config(p_org uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.operations_config(p_org)$$;
revoke all on function public.operations_config(uuid) from public,anon,authenticated;
grant execute on function public.operations_config(uuid) to authenticated;

create function private.operations_save(p_org uuid,p_kind text,p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
<<cfg>>
declare target uuid; old_value jsonb; new_value jsonb; expected bigint; name_en text; name_ar text; active boolean; profile public.branch_profiles; gov public.delivery_governorates; zone public.delivery_zones; time_zone text; selected_branch uuid;
begin
 if not private.organization_can(p_org,'settings.manage') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if jsonb_typeof(p) is distinct from 'object' then raise exception 'INVALID_CONFIGURATION'; end if;
 target=nullif(p->>'id','')::uuid; expected=coalesce((p->>'version')::bigint,0);
 name_en=trim(coalesce(p->>'name_en','')); name_ar=trim(coalesce(p->>'name_ar','')); active=coalesce((p->>'active')::boolean,true);
 if length(name_en) not between 1 and 120 or length(name_ar) not between 1 and 120 then raise exception 'INVALID_NAME'; end if;
 if p_kind='branch' then
  if length(coalesce(p->>'address',''))>500 or length(coalesce(p->>'phone',''))>50 or length(coalesce(p->>'business_hours',''))>500 or length(coalesce(p->>'governorate',''))>120 or length(coalesce(p->>'area',''))>120 then raise exception 'INVALID_BRANCH_DETAILS'; end if;
  if target is null then
   -- Legacy commerce still uses a single store catalog. Do not publish any
   -- other tenant's branches through that catalog before its tenant migration.
   if not exists(select 1 from private.legacy_organization where organization_id=p_org) then raise exception 'COMMERCE_TENANT_NOT_ENABLED'; end if;
   select timezone into time_zone from public.organization_settings where organization_id=p_org;
   insert into public.branches(name,active,timezone) values(name_en,active,time_zone) returning id into target;
   insert into public.organization_branches values(p_org,target,active);
   insert into public.branch_profiles(organization_id,branch_id,code,name_ar) values(p_org,target,upper(trim(p->>'code')),name_ar);
  else
   select * into profile from public.branch_profiles where organization_id=p_org and branch_id=target for update;
   if not found then raise exception 'NOT_FOUND'; end if;
   if profile.version<>expected then raise exception 'STALE_CONFIGURATION'; end if;
   old_value=to_jsonb(profile);
   update public.branches set name=cfg.name_en,active=cfg.active where id=target;
   update public.organization_branches ob set active=cfg.active where ob.organization_id=p_org and ob.branch_id=target;
  end if;
  update public.branch_profiles b set code=upper(trim(p->>'code')),name_ar=cfg.name_ar,governorate=coalesce(p->>'governorate',''),area=coalesce(p->>'area',''),address=coalesce(p->>'address',''),phone=coalesce(p->>'phone',''),business_hours=coalesce(p->>'business_hours',''),delivery_enabled=coalesce((p->>'delivery_enabled')::boolean,false),pickup_enabled=coalesce((p->>'pickup_enabled')::boolean,true),dine_in_enabled=coalesce((p->>'dine_in_enabled')::boolean,true),version=b.version+1 where organization_id=p_org and branch_id=target returning to_jsonb(b) into new_value;
 elsif p_kind='governorate' then
  if target is null then insert into public.delivery_governorates(organization_id,name_en,name_ar,active) values(p_org,name_en,name_ar,active) returning id into target;
  else
   select * into gov from public.delivery_governorates where organization_id=p_org and id=target for update;
   if not found then raise exception 'NOT_FOUND'; end if;
   if gov.version<>expected then raise exception 'STALE_CONFIGURATION'; end if;
   old_value=to_jsonb(gov);
   update public.delivery_governorates g set name_en=cfg.name_en,name_ar=cfg.name_ar,active=cfg.active,version=g.version+1 where g.id=target;
  end if;
  select to_jsonb(g) into new_value from public.delivery_governorates g where id=target;
 elsif p_kind='zone' then
  if jsonb_typeof(p->'branch_ids') is distinct from 'array' or jsonb_array_length(p->'branch_ids') not between 1 and 100 then raise exception 'BRANCH_REQUIRED'; end if;
  if target is null then
   insert into public.delivery_zones(organization_id,governorate_id,name_en,name_ar,fee_minor,minimum_minor,estimated_minutes,notes,active)
   values(p_org,(p->>'governorate_id')::uuid,name_en,name_ar,(p->>'fee_minor')::bigint,coalesce((p->>'minimum_minor')::bigint,0),nullif(p->>'estimated_minutes','')::integer,coalesce(p->>'notes',''),active) returning id into target;
  else
   select * into zone from public.delivery_zones where organization_id=p_org and id=target for update;
   if not found then raise exception 'NOT_FOUND'; end if;
   if zone.version<>expected then raise exception 'STALE_CONFIGURATION'; end if;
   old_value=to_jsonb(zone);
   update public.delivery_zones z set governorate_id=(p->>'governorate_id')::uuid,name_en=cfg.name_en,name_ar=cfg.name_ar,fee_minor=(p->>'fee_minor')::bigint,minimum_minor=coalesce((p->>'minimum_minor')::bigint,0),estimated_minutes=nullif(p->>'estimated_minutes','')::integer,notes=coalesce(p->>'notes',''),active=cfg.active,version=z.version+1 where z.id=target;
   delete from public.delivery_zone_branches where organization_id=p_org and zone_id=target;
  end if;
  for selected_branch in select distinct value::uuid from jsonb_array_elements_text(p->'branch_ids') loop
   insert into public.delivery_zone_branches values(p_org,target,selected_branch);
  end loop;
  select to_jsonb(z) into new_value from public.delivery_zones z where id=target;
 else raise exception 'INVALID_CONFIGURATION'; end if;
 insert into public.organization_audit_events(organization_id,actor_id,event,before_value,after_value) values(p_org,auth.uid(),p_kind||'.save',old_value,new_value);
 return target;
end $$;
revoke all on function private.operations_save(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.operations_save(uuid,text,jsonb) to authenticated;
create function public.operations_save(p_org uuid,p_kind text,p jsonb) returns uuid language sql security invoker set search_path='' as $$select private.operations_save(p_org,p_kind,p)$$;
revoke all on function public.operations_save(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.operations_save(uuid,text,jsonb) to authenticated;
commit;
