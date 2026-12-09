begin;

alter table public.vendor_items add column enabled boolean not null default true;

-- Keep archived relationships available to the editor, and exclude them from
-- new purchases. Existing purchase rows retain their own pack and price data.
do $$
declare
  definition text;
  original text;
begin
  original := pg_get_functiondef('private.inventory_command(uuid,text,uuid,jsonb)'::regprocedure);
  definition := replace(original,
    'where organization_id=p_org and vendor_id=po.vendor_id and item_id=item.id;',
    'where organization_id=p_org and vendor_id=po.vendor_id and item_id=item.id and enabled;');
  if definition = original then raise exception 'PURCHASE_LOOKUP_CHANGED'; end if;
  original := definition;
  definition := replace(definition, 'preferred=excluded.preferred,version=public.vendor_items.version+1',
    'preferred=excluded.preferred,enabled=true,version=public.vendor_items.version+1');
  if definition = original then raise exception 'SUPPLIER_UPSERT_CHANGED'; end if;
  execute definition;

  original := pg_get_functiondef('private.inventory_read_base(uuid,uuid,text,integer,text,uuid,text)'::regprocedure);
  definition := replace(original, 'vi.vendor_id=v.id) item_count', 'vi.vendor_id=v.id and vi.enabled) item_count');
  definition := replace(definition, 'elsif p_view=''vendor_items'' then', $read$
 elsif p_view in ('vendor_items','vendor_items_edit') then
   if p_view='vendor_items_edit' and not private.organization_can(p_org,'vendors.manage',p_branch) then
     raise exception 'FORBIDDEN' using errcode='42501';
   end if;$read$);
  definition := replace(definition, 'v.vendor_id=p_id and i.active', 'v.vendor_id=p_id and ((v.enabled and i.active) or p_view=''vendor_items_edit'')');
  definition := replace(definition, 'v.*,i.name,i.name_ar,i.base_unit,', 'v.*,i.name,i.name_ar,i.sku,i.active item_active,i.base_unit,');
  if definition = original then raise exception 'SUPPLIER_READ_CHANGED'; end if;
  execute definition;
end $$;

create function private.supplier_save(p_org uuid,p_action text,p_key uuid,p jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  branch uuid := (p->>'branch_id')::uuid;
  metadata jsonb := p->'supplier';
  packages jsonb := p->'packages';
  supplier_name text := lower(trim(metadata->>'name'));
  supplier_id uuid;
  previous private.inventory_requests;
  result jsonb;
  package jsonb;
  item_id_value uuid;
begin
  if auth.uid() is null or branch is null or not private.inventory_enabled(p_org)
    or not private.organization_can(p_org,'vendors.manage',branch) then
    raise exception 'FORBIDDEN' using errcode='42501';
  end if;
  if p_key is null or p_action is distinct from 'supplier.save' or jsonb_typeof(packages) is distinct from 'array'
    or supplier_name is null or supplier_name = '' then raise exception 'INVALID_REQUEST'; end if;
  perform private.inventory_keys(p,array['branch_id','supplier','packages']);
  if (select count(distinct (value->>'item_id')::uuid) from jsonb_array_elements(packages)) <> jsonb_array_length(packages) then
    raise exception 'DUPLICATE_SUPPLIER_ITEM';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_key::text,0));
  select * into previous from private.inventory_requests where organization_id=p_org and key=p_key;
  if found then
    if previous.action<>p_action or previous.payload<>p then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return previous.response;
  end if;

  -- Serialize attempts to use the same normalized supplier name.
  perform pg_advisory_xact_lock(hashtextextended(p_org::text||':supplier:'||supplier_name,0));
  if exists(select 1 from public.vendors v where v.organization_id=p_org and lower(trim(v.name))=supplier_name
      and v.id is distinct from (metadata->>'id')::uuid)
    and not exists(select 1 from public.vendors v where v.organization_id=p_org and v.id=(metadata->>'id')::uuid and lower(trim(v.name))=supplier_name) then
    raise exception 'DUPLICATE_SUPPLIER';
  end if;
  result := private.inventory_command(p_org,'vendor.save',gen_random_uuid(),metadata);
  supplier_id := (result->>'id')::uuid;

  for package in select value from jsonb_array_elements(packages) order by (value->>'item_id')::uuid loop
    item_id_value := (package->>'item_id')::uuid;
    if package->'remove' = 'true'::jsonb then
      perform private.inventory_keys(package,array['item_id','version','remove']);
      perform 1 from public.inventory_items where organization_id=p_org and id=item_id_value for update;
      update public.vendor_items set enabled=false,preferred=false,version=version+1
        where organization_id=p_org and vendor_id=supplier_id and item_id=item_id_value
          and version=(package->>'version')::bigint and enabled;
      if not found then raise exception 'VERSION_CONFLICT'; end if;
    else
      perform private.inventory_keys(package,array['item_id','version','purchase_label','unit_id','pack_size','quoted_cost_minor','vendor_code','preferred']);
      perform private.inventory_command(p_org,'vendor_item.save',gen_random_uuid(),package||jsonb_build_object('vendor_id',supplier_id));
    end if;
  end loop;

  insert into private.inventory_requests(organization_id,key,action,payload,response) values(p_org,p_key,p_action,p,result);
  return result;
end $$;

revoke all on function private.supplier_save(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function private.supplier_save(uuid,text,uuid,jsonb) to authenticated;
create function public.supplier_save(p_org uuid,p_action text,p_key uuid,p jsonb)
returns jsonb language sql security invoker set search_path='' as $$select private.supplier_save(p_org,p_action,p_key,p)$$;
revoke all on function public.supplier_save(uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.supplier_save(uuid,text,uuid,jsonb) to authenticated;
commit;
