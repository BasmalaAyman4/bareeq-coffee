begin;

-- The existing global catalog belongs to the legacy organization until
-- commerce itself becomes tenant-aware. New menu products must appear in recipes.
create function private.link_legacy_catalog_product() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.organization_products(organization_id,product_id)
  select organization_id,new.id from private.legacy_organization
  on conflict (product_id) do nothing;
  return new;
end $$;
revoke all on function private.link_legacy_catalog_product() from public,anon,authenticated;
create trigger link_legacy_catalog_product after insert on public.products
for each row execute function private.link_legacy_catalog_product();
insert into public.organization_products(organization_id,product_id)
select l.organization_id,p.id from private.legacy_organization l cross join public.products p
on conflict (product_id) do nothing;

-- Preserve the existing query implementation for other management views.
alter function private.management_read(uuid,uuid,text,integer,text,uuid,text) rename to management_read_base;
create function private.management_read(p_org uuid,p_branch uuid,p_view text,p_page integer default 1,p_search text default '',p_id uuid default null,p_filter text default '') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; totals jsonb; rows jsonb; matches bigint;
begin
  if p_view <> 'counts' then
    return private.management_read_base(p_org,p_branch,p_view,p_page,p_search,p_id,p_filter);
  end if;
  if p_branch is null or not private.organization_can(p_org,'counts.enter',p_branch) then
    raise exception 'FORBIDDEN' using errcode='42501';
  end if;
  if p_page is null or p_page not between 1 and 1000000 or p_search is null or length(p_search)>120
    or p_filter is null or p_filter not in ('','all','draft','in_progress','pending','approved','cancelled') then
    raise exception 'INVALID_FILTER';
  end if;
  select jsonb_build_object('all',count(*),'pending',count(*) filter(where status='pending'),
    'in_progress',count(*) filter(where status='in_progress'),'approved',count(*) filter(where status='approved')),
    count(*) filter(where p_filter in ('','all') or status=p_filter)
  into totals,matches from public.stock_counts
  where organization_id=p_org and branch_id=p_branch
    and (notes ilike '%'||p_search||'%' or id::text ilike '%'||p_search||'%');
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from (
    select c.*,(select count(*) from public.stock_count_lines where count_id=c.id) item_count
    from public.stock_counts c where organization_id=p_org and branch_id=p_branch
      and (notes ilike '%'||p_search||'%' or id::text ilike '%'||p_search||'%')
      and (p_filter in ('','all') or status=p_filter)
    order by created_at desc,id limit 20 offset (p_page-1)*20
  ) t;
  return jsonb_build_object('rows',rows,'total',matches,'page',p_page,'page_size',20,'summary',totals);
end $$;
revoke all on function private.management_read(uuid,uuid,text,integer,text,uuid,text) from public,anon;
grant execute on function private.management_read(uuid,uuid,text,integer,text,uuid,text) to authenticated;
create or replace function public.management_read(p_org uuid,p_branch uuid,p_view text,p_page integer default 1,p_search text default '',p_id uuid default null,p_filter text default '') returns jsonb
language sql stable security invoker set search_path='' as $$select private.management_read(p_org,p_branch,p_view,p_page,p_search,p_id,p_filter)$$;
revoke all on function private.management_read_base(uuid,uuid,text,integer,text,uuid,text) from public,anon,authenticated;

-- Enable only the management modules with existing transaction implementations.
update public.feature_entitlements e set enabled=true from private.legacy_organization l
where e.organization_id=l.organization_id and e.feature in ('recipes','stock_counts','expenses');
commit;
