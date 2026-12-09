begin;

-- Compose the existing commands inside a single database transaction.
create function private.inventory_create_with_opening(p_org uuid, p_action text, p_key uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  branch uuid := (p->>'branch_id')::uuid;
  previous private.inventory_requests;
  item jsonb;
  opening jsonb := p->'opening';
begin
  if p_key is null or p_action is distinct from 'item.create_with_opening' then
    raise exception 'INVALID_REQUEST';
  end if;
  if branch is null or not private.inventory_enabled(p_org)
    or not private.organization_can(p_org, 'inventory.manage', branch)
    or not private.organization_can(p_org, 'inventory.adjust', branch) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  perform private.inventory_keys(p, array['branch_id','opening','name','name_ar','sku','category','base_unit','minimum_quantity']);
  perform private.inventory_keys(opening, array['quantity','unit_id','unit_cost_minor','notes']);
  perform pg_advisory_xact_lock(hashtextextended(p_org::text || p_key::text, 0));
  select * into previous from private.inventory_requests where organization_id = p_org and key = p_key;
  if found then
    if previous.action <> p_action or previous.payload <> p then
      raise exception 'IDEMPOTENCY_CONFLICT';
    end if;
    return previous.response;
  end if;

  item := private.inventory_command(p_org, 'item.save', gen_random_uuid(), p - 'branch_id' - 'opening');
  perform private.stock_entry(p_org, 'opening', gen_random_uuid(), opening || jsonb_build_object(
    'branch_id', branch, 'item_id', item->>'id', 'confirmed', true, 'reason', 'Opening stock'
  ));
  insert into private.inventory_requests(organization_id,key,action,payload,response)
    values(p_org,p_key,p_action,p,item);
  return item;
end $$;

revoke all on function private.inventory_create_with_opening(uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function private.inventory_create_with_opening(uuid,text,uuid,jsonb) to authenticated;
create function public.inventory_create_with_opening(p_org uuid, p_action text, p_key uuid, p jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.inventory_create_with_opening(p_org,p_action,p_key,p)
$$;
revoke all on function public.inventory_create_with_opening(uuid,text,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.inventory_create_with_opening(uuid,text,uuid,jsonb) to authenticated;
commit;
