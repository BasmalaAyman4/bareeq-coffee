begin;
alter table public.organization_memberships add column access_version bigint not null default 1;
create function private.employee_access_read(p_org uuid,p_member uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m public.organization_memberships;
begin
 if not private.organization_can(p_org,'members.manage') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select * into m from public.organization_memberships where organization_id=p_org and user_id=p_member;
 if not found then raise exception 'NOT_FOUND'; end if;
 return jsonb_build_object('active',m.active,'all_branches',m.all_branches,'version',m.access_version,'branch_ids',coalesce((select jsonb_agg(branch_id) from public.membership_branches where organization_id=p_org and user_id=p_member),'[]'));
end $$;
revoke all on function private.employee_access_read(uuid,uuid) from public,anon,authenticated;
grant execute on function private.employee_access_read(uuid,uuid) to authenticated;
create function public.employee_access_read(p_org uuid,p_member uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.employee_access_read(p_org,p_member)$$;
revoke all on function public.employee_access_read(uuid,uuid) from public,anon,authenticated;
grant execute on function public.employee_access_read(uuid,uuid) to authenticated;

create function private.employee_access_save(p_org uuid,p_member uuid,p_version bigint,p_active boolean,p_all boolean,p_branches uuid[]) returns void language plpgsql security definer set search_path='' as $$
declare m public.organization_memberships; before_value jsonb; after_value jsonb;
begin
 if not private.organization_can(p_org,'members.manage') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select * into m from public.organization_memberships where organization_id=p_org and user_id=p_member for update;
 if not found or m.role='owner' or p_member=auth.uid() then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if m.access_version<>p_version then raise exception 'STALE_CONFIGURATION'; end if;
 if p_active is null or p_all is null or p_branches is null or cardinality(p_branches)>100 or (p_active and not p_all and cardinality(p_branches)=0) then raise exception 'INVALID_BRANCH_ASSIGNMENT'; end if;
 if exists(select 1 from unnest(p_branches) as x(branch_id) where x.branch_id is null or not exists(select 1 from public.organization_branches ob where ob.organization_id=p_org and ob.branch_id=x.branch_id and ob.active)) then raise exception 'INVALID_BRANCH_ASSIGNMENT'; end if;
 before_value=private.employee_access_read(p_org,p_member);
 update public.organization_memberships set active=p_active,all_branches=p_all,access_version=access_version+1 where organization_id=p_org and user_id=p_member;
 delete from public.membership_branches where organization_id=p_org and user_id=p_member;
 if not p_all then insert into public.membership_branches(organization_id,user_id,branch_id) select p_org,p_member,x.branch_id from (select distinct unnest(p_branches) branch_id)x; end if;
 if exists(select 1 from private.legacy_organization where organization_id=p_org) then
  update public.staff_roles set active=p_active where user_id=p_member;
  if not p_active then perform private.revoke_staff_sessions(p_member); end if;
 end if;
 after_value=private.employee_access_read(p_org,p_member);
 insert into public.organization_audit_events(organization_id,actor_id,event,before_value,after_value) values(p_org,auth.uid(),'employee.access.save',before_value||jsonb_build_object('user_id',p_member),after_value||jsonb_build_object('user_id',p_member));
end $$;
revoke all on function private.employee_access_save(uuid,uuid,bigint,boolean,boolean,uuid[]) from public,anon,authenticated;
grant execute on function private.employee_access_save(uuid,uuid,bigint,boolean,boolean,uuid[]) to authenticated;
create function public.employee_access_save(p_org uuid,p_member uuid,p_version bigint,p_active boolean,p_all boolean,p_branches uuid[]) returns void language sql security invoker set search_path='' as $$select private.employee_access_save(p_org,p_member,p_version,p_active,p_all,p_branches)$$;
revoke all on function public.employee_access_save(uuid,uuid,bigint,boolean,boolean,uuid[]) from public,anon,authenticated;
grant execute on function public.employee_access_save(uuid,uuid,bigint,boolean,boolean,uuid[]) to authenticated;
commit;
