begin;
grant select on private.legacy_organization to service_role;
alter table public.organization_memberships
 add column full_name text not null default '' check(length(full_name)<=120),
 add column phone text not null default '' check(length(phone)<=50),
 add column contact_email text not null default '' check(length(contact_email)<=254);

-- The existing commerce/auth bridge supports the legacy organization and
-- cashier accounts only. Do not silently grant unimplemented role privileges.
create function private.staff_owner_in_org(p_org uuid,p_actor uuid,p_session uuid) returns boolean
language sql stable set search_path='' as $$
 select public.bareeq_staff(p_actor,p_session)='founder'
 and exists(select 1 from private.legacy_organization where organization_id=p_org)
 and exists(select 1 from public.organization_memberships m join public.organizations o on o.id=m.organization_id
 where m.organization_id=p_org and m.user_id=p_actor and m.role='owner' and m.active and not m.must_change_password and o.status='active')
$$;
revoke all on function private.staff_owner_in_org(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function private.staff_owner_in_org(uuid,uuid,uuid) to service_role;

create function public.bareeq_employee_validate(p_org uuid,p_actor uuid,p_session uuid,p_code text,p_name text,p_phone text,p_email text,p_all boolean,p_branches uuid[]) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if private.staff_owner_in_org(p_org,p_actor,p_session) is distinct from true then raise exception 'FORBIDDEN'; end if;
 if p_code is null or p_code !~ '^[0-9]{2,12}$' or length(trim(coalesce(p_name,''))) not between 1 and 120 or length(coalesce(p_phone,''))>50 or length(coalesce(p_email,''))>254 then raise exception 'INVALID_EMPLOYEE'; end if;
 if exists(select 1 from public.staff_roles where user_code=p_code) then raise exception 'EMPLOYEE_CODE_EXISTS'; end if;
 if p_all is null or p_branches is null or cardinality(p_branches)>100 or (not p_all and cardinality(p_branches)=0) then raise exception 'INVALID_BRANCH_ASSIGNMENT'; end if;
 if exists(select 1 from unnest(p_branches) as x(branch_id) where x.branch_id is null or not exists(select 1 from public.organization_branches ob join public.branches b on b.id=ob.branch_id where ob.organization_id=p_org and ob.branch_id=x.branch_id and ob.active and b.active)) then raise exception 'INVALID_BRANCH_ASSIGNMENT'; end if;
end $$;
revoke all on function public.bareeq_employee_validate(uuid,uuid,uuid,text,text,text,text,boolean,uuid[]) from public,anon,authenticated;
grant execute on function public.bareeq_employee_validate(uuid,uuid,uuid,text,text,text,text,boolean,uuid[]) to service_role;
create function public.bareeq_employee_provision(p_org uuid,p_actor uuid,p_session uuid,p_user uuid,p_code text,p_name text,p_phone text,p_email text,p_all boolean,p_branches uuid[]) returns uuid
language plpgsql security invoker set search_path='' as $$
begin
 perform public.bareeq_employee_validate(p_org,p_actor,p_session,p_code,p_name,p_phone,p_email,p_all,p_branches);
 insert into public.staff_roles(user_id,role,user_code,active,must_change_password) values(p_user,'cashier',p_code,true,true);
 insert into public.organization_memberships(organization_id,user_id,role,active,must_change_password,all_branches,full_name,phone,contact_email)
 values(p_org,p_user,'cashier',true,true,p_all,trim(p_name),coalesce(p_phone,''),coalesce(p_email,''));
 if not p_all then insert into public.membership_branches(organization_id,user_id,branch_id) select p_org,p_user,x.branch_id from (select distinct unnest(p_branches) branch_id)x; end if;
 insert into public.organization_audit_events(organization_id,actor_id,event,after_value) values(p_org,p_actor,'employee.created',jsonb_build_object('user_id',p_user,'code',p_code,'role','cashier','all_branches',p_all,'branch_ids',p_branches));
 return p_user;
end $$;
revoke all on function public.bareeq_employee_provision(uuid,uuid,uuid,uuid,text,text,text,text,boolean,uuid[]) from public,anon,authenticated;
grant execute on function public.bareeq_employee_provision(uuid,uuid,uuid,uuid,text,text,text,text,boolean,uuid[]) to service_role;

-- Login identifiers are resolved from Auth only inside a service-only lookup.
create function private.staff_login_email(p_code text) returns text
language sql stable security definer set search_path='' as $$
 select u.email::text from auth.users u join public.staff_roles r on r.user_id=u.id
 join public.organization_memberships m on m.user_id=u.id join private.legacy_organization l on l.organization_id=m.organization_id
 join public.organizations o on o.id=m.organization_id
 where r.user_code=p_code and r.active and m.active and o.status='active' and r.role in ('cashier','founder')
 and m.role=case when r.role='founder' then 'owner' else 'cashier' end
$$;
revoke all on function private.staff_login_email(text) from public,anon,authenticated;
grant execute on function private.staff_login_email(text) to service_role;
create function public.bareeq_staff_login_email(p_code text) returns text language sql stable security invoker set search_path='' as $$select private.staff_login_email(p_code)$$;
revoke all on function public.bareeq_staff_login_email(text) from public,anon,authenticated;
grant execute on function public.bareeq_staff_login_email(text) to service_role;

create function public.bareeq_employee_reset_authorize(p_org uuid,p_actor uuid,p_session uuid,p_user uuid) returns void language plpgsql security invoker set search_path='' as $$
begin
 if private.staff_owner_in_org(p_org,p_actor,p_session) is distinct from true or not exists(select 1 from public.organization_memberships m join public.staff_roles r on r.user_id=m.user_id where m.organization_id=p_org and m.user_id=p_user and m.role='cashier' and r.role='cashier') then raise exception 'FORBIDDEN'; end if;
end $$;
revoke all on function public.bareeq_employee_reset_authorize(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bareeq_employee_reset_authorize(uuid,uuid,uuid,uuid) to service_role;

-- Both authorization layers must agree after a password change/reset.
create or replace function public.bareeq_password_done(p_user uuid,p_reset boolean) returns void language plpgsql security invoker set search_path='' as $$
begin
 update public.staff_roles set must_change_password=p_reset where user_id=p_user;
 update public.organization_memberships m set must_change_password=p_reset where m.user_id=p_user and exists(select 1 from private.legacy_organization l where l.organization_id=m.organization_id);
 perform private.revoke_staff_sessions(p_user);
end $$;
revoke all on function public.bareeq_password_done(uuid,boolean) from public,anon,authenticated;
grant execute on function public.bareeq_password_done(uuid,boolean) to service_role;
-- Include profile fields without changing the management query contract.
do $$ declare definition text; before_text text='m.must_change_password,r.user_code'; begin
 definition=pg_get_functiondef('private.management_read_base(uuid,uuid,text,integer,text,uuid,text)'::regprocedure);
 if strpos(definition,before_text)=0 then raise exception 'Unexpected employee query'; end if;
 execute replace(definition,before_text,'m.must_change_password,r.user_code,m.full_name,m.phone,m.contact_email');
end $$;
commit;
