begin;
create function private.management_read(p_org uuid,p_branch uuid,p_view text,p_page integer default 1,p_search text default '',p_id uuid default null,p_filter text default '') returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rows jsonb; total bigint; skip integer; permission_name text; summary jsonb='{}';
begin
 permission_name=case when p_view in ('counts','count') then 'counts.enter' when p_view='expenses' then 'expenses.manage' when p_view in ('recipes','catalog') then 'recipes.manage' when p_view='employees' then 'members.read' end;
 if permission_name is null or p_branch is null or not private.organization_can(p_org,permission_name,p_branch) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p_page is null or p_page not between 1 and 1000000 or p_search is null or length(p_search)>120 then raise exception 'INVALID_FILTER'; end if;
 skip=(p_page-1)*20;
 if p_view='counts' then
 select count(*) into total from public.stock_counts where organization_id=p_org and branch_id=p_branch;
 select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(select c.*,(select count(*) from public.stock_count_lines where count_id=c.id) item_count from public.stock_counts c where organization_id=p_org and branch_id=p_branch order by created_at desc,id limit 20 offset skip)t;
 elsif p_view='count' then
 select to_jsonb(c) into summary from public.stock_counts c where organization_id=p_org and branch_id=p_branch and id=p_id;
 if summary is null then raise exception 'NOT_FOUND'; end if;
 select count(*) into total from public.stock_count_lines where count_id=p_id;
 select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(select l.*,i.name,i.base_unit,(l.actual-l.expected)::text variance,((l.actual-l.expected)*l.unit_cost_minor)::text variance_minor from public.stock_count_lines l join public.inventory_items i on i.id=l.item_id where count_id=p_id order by i.name,i.id limit 20 offset skip)t;
 elsif p_view='expenses' then
 select count(*),jsonb_build_object('total_minor',coalesce(sum(amount_minor) filter(where voided_at is null),0)::text) into total,summary from public.operating_expenses where organization_id=p_org and branch_id=p_branch and (description||' '||category) ilike '%'||p_search||'%';
 select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(select * from public.operating_expenses where organization_id=p_org and branch_id=p_branch and (description||' '||category) ilike '%'||p_search||'%' order by expense_date desc,created_at desc,id limit 20 offset skip)t;
 elsif p_view='recipes' then
 select count(*) into total from public.recipe_versions where organization_id=p_org;
 select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(select r.*,p.name product_name from public.recipe_versions r join public.products p on p.id=r.product_id where organization_id=p_org order by r.created_at desc,r.id limit 20 offset skip)t;
 elsif p_view='catalog' then
 select count(*) into total from public.organization_products o join public.products p on p.id=o.product_id where organization_id=p_org and p.active and p.name ilike '%'||p_search||'%';
 select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(select p.id,p.name,
 (select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'name',v.name)),'[]') from public.variants v where v.product_id=p.id) variants,
 (select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name)),'[]') from public.product_modifiers pm join public.modifiers m on m.id=pm.modifier_id where pm.product_id=p.id) modifiers,
 (select coalesce(jsonb_agg(to_jsonb(r)),'[]') from public.recipe_versions r where r.organization_id=p_org and r.product_id=p.id and not exists(select 1 from public.recipe_versions n where n.organization_id=r.organization_id and n.product_id=r.product_id and n.variant_id is not distinct from r.variant_id and n.modifier_id is not distinct from r.modifier_id and n.fulfillment=r.fulfillment and n.version>r.version)) recipes
 from public.organization_products o join public.products p on p.id=o.product_id where organization_id=p_org and p.active and p.name ilike '%'||p_search||'%' order by p.name,p.id limit 20 offset skip)t;
 elsif p_view='employees' then
 select count(*) into total from public.organization_memberships where organization_id=p_org;
 select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(select m.user_id,m.role,m.active,m.all_branches,m.must_change_password,r.user_code from public.organization_memberships m left join public.staff_roles r on r.user_id=m.user_id where organization_id=p_org order by m.created_at,m.user_id limit 20 offset skip)t;
 end if;
 return jsonb_build_object('rows',rows,'total',total,'page',p_page,'page_size',20,'summary',summary);
end $$;
revoke all on function private.management_read(uuid,uuid,text,integer,text,uuid,text) from public,anon;
grant execute on function private.management_read(uuid,uuid,text,integer,text,uuid,text) to authenticated;
create function public.management_read(p_org uuid,p_branch uuid,p_view text,p_page integer default 1,p_search text default '',p_id uuid default null,p_filter text default '') returns jsonb language sql security invoker set search_path='' as $$select private.management_read(p_org,p_branch,p_view,p_page,p_search,p_id,p_filter)$$;
revoke all on function public.management_read(uuid,uuid,text,integer,text,uuid,text) from public,anon;
grant execute on function public.management_read(uuid,uuid,text,integer,text,uuid,text) to authenticated;
commit;
