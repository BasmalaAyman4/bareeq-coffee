begin;
create function public.inventory_context() returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('organization_id',o.id,'name',s.display_name,'currency',s.currency,'timezone',s.timezone,
 'procurement',private.inventory_enabled(o.id,'procurement'),
 'branches',(select coalesce(jsonb_agg(jsonb_build_object('id',b.branch_id,'name',legacy.name) order by legacy.name),'[]'::jsonb)
 from public.organization_branches b join public.branches legacy on legacy.id=b.branch_id where b.organization_id=o.id and b.active))), '[]'::jsonb)
 from public.organizations o join public.organization_settings s on s.organization_id=o.id where private.inventory_enabled(o.id)
$$;
revoke all on function public.inventory_context() from public,anon;
grant execute on function public.inventory_context() to authenticated;

create function private.inventory_read(p_org uuid,p_branch uuid,p_view text,p_page integer default 1,p_search text default '',p_id uuid default null,p_filter text default '')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rows jsonb; total bigint; skip integer; doc public.purchases; summary jsonb;
begin
 if p_branch is null or not private.inventory_enabled(p_org) or not private.organization_can(p_org,'inventory.read',p_branch) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p_page is null or p_page not between 1 and 1000000 or p_search is null or length(p_search)>120 or p_filter is null then raise exception 'INVALID_FILTER'; end if;
 skip=(p_page-1)*20;
 if p_view in ('purchases','purchase','receipt_items') and not private.inventory_enabled(p_org,'procurement') then raise exception 'FEATURE_DISABLED'; end if;
 if p_view='overview' then
  select jsonb_build_object('item_count',count(*),'low_count',count(*) filter(where coalesce(b.quantity-b.reserved_quantity,0)>0 and coalesce(b.quantity-b.reserved_quantity,0)<=i.minimum_quantity),
   'out_count',count(*) filter(where coalesce(b.quantity-b.reserved_quantity,0)<=0)) into summary
  from public.inventory_items i left join public.stock_balances b on b.organization_id=i.organization_id and b.item_id=i.id and b.branch_id=p_branch
  where i.organization_id=p_org and i.active;
  return summary||jsonb_build_object('value_minor',(select coalesce(sum(value_minor),0)::text from public.stock_balances where organization_id=p_org and branch_id=p_branch),
   'pending_purchases',(select count(*) from public.purchases where organization_id=p_org and branch_id=p_branch and status in ('ordered','partially_received')));
 elsif p_view='items' then
  if p_filter not in ('','active','inactive','low','out') then raise exception 'INVALID_FILTER'; end if;
  select count(*) into total from public.inventory_items i left join public.stock_balances b on b.organization_id=i.organization_id and b.item_id=i.id and b.branch_id=p_branch
  where i.organization_id=p_org and (i.name||' '||i.name_ar||' '||i.sku||' '||i.category) ilike '%'||p_search||'%'
   and (p_filter='' or (p_filter='active' and i.active) or (p_filter='inactive' and not i.active) or (p_filter='low' and i.active and coalesce(b.quantity-b.reserved_quantity,0)>0 and coalesce(b.quantity-b.reserved_quantity,0)<=i.minimum_quantity) or (p_filter='out' and i.active and coalesce(b.quantity-b.reserved_quantity,0)<=0));
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from (
   select i.*,coalesce(b.quantity,0)::text quantity,coalesce(b.reserved_quantity,0)::text reserved_quantity,coalesce(b.quantity-b.reserved_quantity,0)::text available_quantity,
    coalesce(b.value_minor,0)::text value_minor,case when b.quantity>0 then (b.value_minor/b.quantity)::text end unit_cost_minor
   from public.inventory_items i left join public.stock_balances b on b.organization_id=i.organization_id and b.item_id=i.id and b.branch_id=p_branch
   where i.organization_id=p_org and (i.name||' '||i.name_ar||' '||i.sku||' '||i.category) ilike '%'||p_search||'%'
    and (p_filter='' or (p_filter='active' and i.active) or (p_filter='inactive' and not i.active) or (p_filter='low' and i.active and coalesce(b.quantity-b.reserved_quantity,0)>0 and coalesce(b.quantity-b.reserved_quantity,0)<=i.minimum_quantity) or (p_filter='out' and i.active and coalesce(b.quantity-b.reserved_quantity,0)<=0))
   order by i.name,i.id limit 20 offset skip)t;
 elsif p_view='vendors' then
  select count(*) into total from public.vendors where organization_id=p_org and (name||' '||contact||' '||phone) ilike '%'||p_search||'%';
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(select v.*,(select count(*) from public.vendor_items vi where vi.organization_id=p_org and vi.vendor_id=v.id) item_count from public.vendors v
   where organization_id=p_org and (name||' '||contact||' '||phone) ilike '%'||p_search||'%' order by name,id limit 20 offset skip)t;
 elsif p_view='vendor_items' then
  select count(*) into total from public.vendor_items v join public.inventory_items i on i.id=v.item_id where v.organization_id=p_org and v.vendor_id=p_id and i.active and (p_filter='' or i.id::text=p_filter) and (i.name||' '||i.name_ar||' '||i.sku) ilike '%'||p_search||'%';
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(select v.*,i.name,i.name_ar,i.base_unit,(v.pack_size*u.base_factor)::text base_factor from public.vendor_items v join public.inventory_items i on i.id=v.item_id join public.measurement_units u on u.id=v.unit_id
   where v.organization_id=p_org and v.vendor_id=p_id and i.active and (p_filter='' or i.id::text=p_filter) and (i.name||' '||i.name_ar||' '||i.sku) ilike '%'||p_search||'%' order by i.name,i.id limit 20 offset skip)t;
 elsif p_view='purchases' then
  select count(*) into total from public.purchases p join public.vendors v on v.id=p.vendor_id where p.organization_id=p_org and p.branch_id=p_branch and (p.number::text||' '||p.reference||' '||v.name) ilike '%'||p_search||'%';
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(select p.*,v.name vendor_name from public.purchases p join public.vendors v on v.id=p.vendor_id where p.organization_id=p_org and p.branch_id=p_branch and (p.number::text||' '||p.reference||' '||v.name) ilike '%'||p_search||'%' order by p.created_at desc,p.id limit 20 offset skip)t;
 elsif p_view in ('purchase','receipt_items') then
  select * into doc from public.purchases where organization_id=p_org and branch_id=p_branch and id=p_id;
  if not found then raise exception 'NOT_FOUND'; end if;
  if p_view='purchase' then
   return to_jsonb(doc)||jsonb_build_object('items',(select coalesce(jsonb_agg(to_jsonb(i) order by item_name,id),'[]') from public.purchase_items i where purchase_id=doc.id));
  end if;
  select count(*) into total from public.purchase_receipt_items r join public.purchase_items i on i.id=r.purchase_item_id where i.purchase_id=doc.id;
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(select r.*,i.item_name,i.purchase_label,i.base_unit,pr.created_at,
   coalesce((select sum(quantity) from public.purchase_returns where receipt_item_id=r.id),0)::text returned_quantity
   from public.purchase_receipt_items r join public.purchase_items i on i.id=r.purchase_item_id join public.purchase_receipts pr on pr.id=r.receipt_id
   where i.purchase_id=doc.id order by pr.created_at desc,r.id limit 20 offset skip)t;
 elsif p_view='movements' then
  if p_filter not in ('','opening','purchase_receipt','purchase_return','waste','adjustment') then raise exception 'INVALID_FILTER'; end if;
  select count(*) into total from public.stock_movements m join public.inventory_items i on i.id=m.item_id where m.organization_id=p_org and m.branch_id=p_branch and (p_id is null or m.item_id=p_id) and (p_filter='' or m.kind=p_filter) and (i.name||' '||i.sku||' '||m.reason) ilike '%'||p_search||'%';
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(select m.*,i.name,i.name_ar,i.base_unit from public.stock_movements m join public.inventory_items i on i.id=m.item_id
   where m.organization_id=p_org and m.branch_id=p_branch and (p_id is null or m.item_id=p_id) and (p_filter='' or m.kind=p_filter) and (i.name||' '||i.sku||' '||m.reason) ilike '%'||p_search||'%' order by m.created_at desc,m.id limit 20 offset skip)t;
 elsif p_view='reconciliation' then
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from(
   select b.item_id,i.name,b.quantity::text balance_quantity,coalesce(m.quantity,0)::text ledger_quantity,b.value_minor::text balance_value,coalesce(m.value_minor,0)::text ledger_value
   from public.stock_balances b join public.inventory_items i on i.id=b.item_id left join(
    select item_id,sum(quantity_change) quantity,sum(value_change_minor) value_minor from public.stock_movements where organization_id=p_org and branch_id=p_branch group by item_id
   )m on m.item_id=b.item_id
   where b.organization_id=p_org and b.branch_id=p_branch and (b.quantity<>coalesce(m.quantity,0) or b.value_minor<>coalesce(m.value_minor,0)) order by b.item_id limit 21)t;
  return jsonb_build_object('rows',rows,'has_more',jsonb_array_length(rows)>20);
 else raise exception 'INVALID_VIEW'; end if;
 return jsonb_build_object('rows',rows,'total',total,'page',p_page,'page_size',20);
end $$;
revoke all on function private.inventory_read(uuid,uuid,text,integer,text,uuid,text) from public,anon;
grant execute on function private.inventory_read(uuid,uuid,text,integer,text,uuid,text) to authenticated;
create function public.inventory_read(p_org uuid,p_branch uuid,p_view text,p_page integer default 1,p_search text default '',p_id uuid default null,p_filter text default '')
returns jsonb language sql stable security invoker set search_path='' as $$ select private.inventory_read(p_org,p_branch,p_view,p_page,p_search,p_id,p_filter) $$;
revoke all on function public.inventory_read(uuid,uuid,text,integer,text,uuid,text) from public,anon;
grant execute on function public.inventory_read(uuid,uuid,text,integer,text,uuid,text) to authenticated;
commit;
