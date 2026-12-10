begin;
create table public.stock_transfers (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,
 source_branch_id uuid not null, destination_branch_id uuid not null,
 number bigint generated always as identity,
 status text not null default 'draft' check(status in ('draft','dispatched','received','cancelled')),
 notes text not null check(length(trim(notes)) between 3 and 1000),
 created_by uuid not null references auth.users, created_at timestamptz not null default now(),
 dispatched_by uuid references auth.users, dispatched_at timestamptz,
 received_by uuid references auth.users, received_at timestamptz,
 unique(organization_id,id), check(source_branch_id<>destination_branch_id),
 foreign key(organization_id,source_branch_id) references public.organization_branches(organization_id,branch_id),
 foreign key(organization_id,destination_branch_id) references public.organization_branches(organization_id,branch_id)
);
create index stock_transfers_source on public.stock_transfers(organization_id,source_branch_id,created_at desc,id);
create index stock_transfers_destination on public.stock_transfers(organization_id,destination_branch_id,created_at desc,id);
create table public.stock_transfer_items (
 organization_id uuid not null, transfer_id uuid not null, item_id uuid not null,
 item_name text not null, base_unit text not null, quantity numeric(20,6) not null check(quantity>0 and quantity<1000000000),
 value_minor numeric(24,6) check(value_minor>=0),
 primary key(transfer_id,item_id),
 foreign key(organization_id,transfer_id) references public.stock_transfers(organization_id,id),
 foreign key(organization_id,item_id) references public.inventory_items(organization_id,id),
 check(base_unit<>'piece' or quantity=trunc(quantity))
);
alter table public.stock_transfers enable row level security;
alter table public.stock_transfer_items enable row level security;
revoke all on public.stock_transfers,public.stock_transfer_items from public,anon,authenticated;
grant select on public.stock_transfers,public.stock_transfer_items to authenticated;
create policy transfer_read on public.stock_transfers for select to authenticated using(
 private.inventory_enabled(organization_id) and (private.organization_can(organization_id,'inventory.read',source_branch_id) or private.organization_can(organization_id,'inventory.read',destination_branch_id)));
create policy transfer_items_read on public.stock_transfer_items for select to authenticated using(exists(select 1 from public.stock_transfers t where t.id=transfer_id));

-- Dedicated types preserve the ledger's distinction from ordinary adjustments.
alter table public.stock_movements drop constraint stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check check(kind in ('opening','purchase_receipt','purchase_return','waste','adjustment','order_consumption','transfer_out','transfer_in'));

create function private.transfer_command(p_org uuid,p_action text,p_key uuid,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare doc public.stock_transfers; item public.inventory_items; line public.stock_transfer_items;
 data jsonb; movement uuid; branch uuid; old_request private.inventory_requests; result jsonb;
begin
 if p_key is null or p_action not in ('create','dispatch','receive','cancel') or p_action is null then raise exception 'INVALID_ACTION'; end if;
 if not private.inventory_enabled(p_org) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p_action='create' then branch=(p->>'source_branch_id')::uuid;
 else select * into doc from public.stock_transfers where organization_id=p_org and id=(p->>'id')::uuid;
 if not found then raise exception 'NOT_FOUND'; end if;
 branch=case when p_action='receive' then doc.destination_branch_id else doc.source_branch_id end; end if;
 if branch is null or not private.organization_can(p_org,'inventory.manage',branch) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||p_key::text,0));
 select * into old_request from private.inventory_requests where organization_id=p_org and key=p_key;
 if found then if old_request.action<>'transfer.'||p_action or old_request.payload<>p then raise exception 'IDEMPOTENCY_CONFLICT'; end if; return old_request.response; end if;
 if p_action='create' then
 perform private.inventory_keys(p,array['source_branch_id','destination_branch_id','notes','items']);
 if not exists(select 1 from public.organization_branches where organization_id=p_org and branch_id=(p->>'destination_branch_id')::uuid and active) then raise exception 'INVALID_DESTINATION'; end if;
 if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') not between 1 and 100 then raise exception 'INVALID_ITEMS'; end if;
 insert into public.stock_transfers(organization_id,source_branch_id,destination_branch_id,notes,created_by) values(p_org,branch,(p->>'destination_branch_id')::uuid,trim(p->>'notes'),auth.uid()) returning * into doc;
 for data in select value from jsonb_array_elements(p->'items') loop
 perform private.inventory_keys(data,array['item_id','quantity']);
 select * into item from public.inventory_items where organization_id=p_org and id=(data->>'item_id')::uuid and active;
 if not found then raise exception 'INVALID_ITEM'; end if;
 insert into public.stock_transfer_items(organization_id,transfer_id,item_id,item_name,base_unit,quantity) values(p_org,doc.id,item.id,item.name,item.base_unit,private.inventory_number(data,'quantity'));
 end loop;
 else
 perform private.inventory_keys(p,array['id']);
 select * into doc from public.stock_transfers where id=doc.id for update;
 if p_action='cancel' then
 if doc.status<>'draft' then raise exception 'INVALID_TRANSITION'; end if;
 update public.stock_transfers set status='cancelled' where id=doc.id;
 elsif p_action='dispatch' then
 if doc.status<>'draft' then raise exception 'INVALID_TRANSITION'; end if;
 for line in select * from public.stock_transfer_items where transfer_id=doc.id order by item_id loop
 if not exists(select 1 from public.inventory_items where id=line.item_id and active) then raise exception 'ITEM_INACTIVE'; end if;
 movement=private.inventory_move(p_org,doc.source_branch_id,line.item_id,'transfer_out',-line.quantity,null,doc.id,'Transfer #'||doc.number);
 update public.stock_transfer_items set value_minor=-(select value_change_minor from public.stock_movements where id=movement) where transfer_id=doc.id and item_id=line.item_id;
 end loop;
 update public.stock_transfers set status='dispatched',dispatched_by=auth.uid(),dispatched_at=now() where id=doc.id;
 elsif p_action='receive' then
 if doc.status<>'dispatched' then raise exception 'INVALID_TRANSITION'; end if;
 for line in select * from public.stock_transfer_items where transfer_id=doc.id order by item_id loop
 perform private.inventory_move(p_org,doc.destination_branch_id,line.item_id,'transfer_in',line.quantity,line.value_minor,doc.id,'Transfer #'||doc.number);
 end loop;
 update public.stock_transfers set status='received',received_by=auth.uid(),received_at=now() where id=doc.id;
 end if; end if;
 select to_jsonb(t) into result from public.stock_transfers t where id=doc.id;
 insert into public.organization_audit_events(organization_id,actor_id,event,after_value) values(p_org,auth.uid(),'transfer.'||p_action,result);
 insert into private.inventory_requests(organization_id,key,action,payload,response) values(p_org,p_key,'transfer.'||p_action,p,result);
 return result;
end $$;
revoke all on function private.transfer_command(uuid,text,uuid,jsonb) from public,anon;
grant execute on function private.transfer_command(uuid,text,uuid,jsonb) to authenticated;
create function public.transfer_command(p_org uuid,p_action text,p_key uuid,p jsonb) returns jsonb language sql security invoker set search_path='' as $$ select private.transfer_command(p_org,p_action,p_key,p) $$;
revoke all on function public.transfer_command(uuid,text,uuid,jsonb) from public,anon;
grant execute on function public.transfer_command(uuid,text,uuid,jsonb) to authenticated;

create function private.transfer_read(p_org uuid,p_branch uuid,p_page integer default 1,p_id uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rows jsonb; total bigint;
begin
 if p_branch is null or not private.inventory_enabled(p_org) or not private.organization_can(p_org,'inventory.read',p_branch) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p_page is null or p_page not between 1 and 1000000 then raise exception 'INVALID_PAGE'; end if;
 select count(*) into total from public.stock_transfers where organization_id=p_org and p_branch in (source_branch_id,destination_branch_id) and (p_id is null or id=p_id);
 select coalesce(jsonb_agg(to_jsonb(t)),'[]') into rows from (select s.*,a.name source_name,b.name destination_name,
 (select coalesce(jsonb_agg(to_jsonb(i) order by i.item_name,i.item_id),'[]') from public.stock_transfer_items i where transfer_id=s.id) items
 from public.stock_transfers s join public.branches a on a.id=s.source_branch_id join public.branches b on b.id=s.destination_branch_id
 where s.organization_id=p_org and p_branch in (source_branch_id,destination_branch_id) and (p_id is null or s.id=p_id) order by s.created_at desc,s.id limit 20 offset (p_page-1)*20)t;
 return jsonb_build_object('rows',rows,'total',total,'page',p_page,'page_size',20);
end $$;
revoke all on function private.transfer_read(uuid,uuid,integer,uuid) from public,anon;
grant execute on function private.transfer_read(uuid,uuid,integer,uuid) to authenticated;
create function public.transfer_read(p_org uuid,p_branch uuid,p_page integer default 1,p_id uuid default null) returns jsonb language sql security invoker set search_path='' as $$select private.transfer_read(p_org,p_branch,p_page,p_id)$$;
revoke all on function public.transfer_read(uuid,uuid,integer,uuid) from public,anon;
grant execute on function public.transfer_read(uuid,uuid,integer,uuid) to authenticated;
commit;
