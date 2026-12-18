begin;

-- Preserve the existing measurement and inventory movement code. The additional
-- transition uses the same locked count and approval permission.
do $$
declare
  definition text := pg_get_functiondef('private.management_command(uuid,text,uuid,jsonb)'::regprocedure);
  original_permission text := $q$p_action='count.approve' then 'counts.approve'$q$;
  original_approval text := $q$elsif p_action='count.approve' then
 perform private.inventory_keys(p,array['id']);
 if doc.status<>'pending' then raise exception 'INVALID_TRANSITION'; end if;$q$;
begin
  if strpos(definition, original_permission)=0 or strpos(definition, original_approval)=0 then
    raise exception 'Unexpected stock count approval definition';
  end if;
  definition := replace(definition, original_permission, $q$p_action in ('count.approve','count.finalize') then 'counts.approve'$q$);
  execute replace(definition, original_approval, $q$elsif p_action in ('count.approve','count.finalize') then
 perform private.inventory_keys(p,array['id']);
 if p_action='count.approve' then
   if doc.status<>'pending' then raise exception 'INVALID_TRANSITION'; end if;
 elsif doc.status<>'in_progress' or not exists(
   select 1 from public.stock_count_lines where count_id=doc.id
 ) or exists(
   select 1 from public.stock_count_lines where count_id=doc.id and (actual is null or measured_at is null)
 ) then raise exception 'COUNT_INCOMPLETE'; end if;$q$);
end $$;

-- Draft sessions are resumable alongside counts with measurements.
do $$
declare
  definition text := pg_get_functiondef('private.management_read_before_count_ux(uuid,uuid,text,integer,text,uuid,text)'::regprocedure);
  progress_filter text := $q$filter(where status='in_progress')$q$;
  item_count text := $q$(select count(*) from public.stock_count_lines where count_id=c.id) item_count$q$;
begin
  if strpos(definition, progress_filter)=0 or strpos(definition, item_count)=0 then
    raise exception 'Unexpected stock count list definition';
  end if;
  definition := replace(definition, progress_filter, $q$filter(where status in ('draft','in_progress'))$q$);
  definition := replace(definition, 'or status=p_filter', $q$or status=p_filter or (p_filter='in_progress' and status='draft')$q$);
  execute replace(definition, item_count, item_count || ', (select count(*) from public.stock_count_lines where count_id=c.id and actual is not null and measured_at is not null) counted_count');
end $$;

do $$
declare
  definition text := pg_get_functiondef('private.management_read(uuid,uuid,text,integer,text,uuid,text)'::regprocedure);
  anchor text := $q$jsonb_build_object('item_count',total,'counted_count',counted,$q$;
begin
  if strpos(definition, anchor)=0 then raise exception 'Unexpected stock count detail definition'; end if;
  execute replace(definition, anchor, anchor || $q$'can_approve',private.organization_can(p_org,'counts.approve',p_branch),'approved_by_name',(select nullif(m.full_name,'') from public.organization_memberships m where m.organization_id=p_org and m.user_id=doc.approved_by),$q$);
end $$;

do $$
declare
  definition text := pg_get_functiondef('public.bareeq_employee_provision(uuid,uuid,uuid,uuid,text,text,text,text,boolean,uuid[])'::regprocedure);
begin
  if strpos(definition, $q$'cashier',p_code,true,true$q$)=0
    or strpos(definition, $q$'cashier',true,true,p_all$q$)=0
  then raise exception 'Unexpected cashier provisioning definition'; end if;
  execute replace(replace(definition,
    $q$'cashier',p_code,true,true$q$, $q$'cashier',p_code,true,false$q$),
    $q$'cashier',true,true,p_all$q$, $q$'cashier',true,false,p_all$q$);
end $$;

update public.staff_roles set must_change_password=false where role='cashier' and must_change_password;
update public.organization_memberships m set must_change_password=false
  where m.role='cashier' and m.must_change_password
    and exists(select 1 from public.staff_roles r where r.user_id=m.user_id and r.role='cashier')
    and exists(select 1 from private.legacy_organization l where l.organization_id=m.organization_id);

create or replace function public.bareeq_password_done(p_user uuid,p_reset boolean) returns void
language plpgsql security invoker set search_path='' as $$
begin
  update public.staff_roles set must_change_password=(p_reset and role<>'cashier') where user_id=p_user;
  update public.organization_memberships m set must_change_password=(p_reset and m.role<>'cashier')
    where m.user_id=p_user and exists(select 1 from private.legacy_organization l where l.organization_id=m.organization_id);
  perform private.revoke_staff_sessions(p_user);
end $$;

commit;
