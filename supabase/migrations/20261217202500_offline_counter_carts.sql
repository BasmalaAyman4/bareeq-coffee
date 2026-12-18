begin;

-- Existing single-item snapshots serve as the authorized option catalog.
-- This mapping freezes an assembled cart to its stable client sale ID.
create table private.offline_counter_carts (
 lease_id uuid not null references private.offline_counter_leases,
 transaction_id uuid not null,
 selections jsonb not null,
 snapshot_id uuid not null,
 primary key (lease_id,transaction_id),
 foreign key (lease_id,snapshot_id) references private.offline_counter_snapshots
);
alter table private.offline_counter_carts enable row level security;
revoke all on private.offline_counter_carts from public,anon,authenticated,service_role;

create function private.offline_counter_replay_cart(
 p_lease uuid,p_transaction uuid,p_selections jsonb,p_collected bigint,p_occurred timestamptz,p_actor uuid,p_session uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 lease private.offline_counter_leases; saved private.offline_counter_carts;
 option_row private.offline_counter_snapshots; entry jsonb;
 draft jsonb; lines jsonb:='[]'; plan jsonb:='[]'; line jsonb;
 count_units integer; snapshot uuid; method text; total bigint:=0; changed boolean:=false;
 quote jsonb; expected_lines jsonb:='[]'; actual_lines jsonb;
begin
 select * into lease from private.offline_counter_leases where id=p_lease for update;
 if not found or lease.employee_id is distinct from p_actor
  or public.bareeq_staff(p_actor,p_session) is distinct from 'cashier'
 then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 select * into saved from private.offline_counter_carts where lease_id=p_lease and transaction_id=p_transaction;
 if found then
  if saved.selections is distinct from p_selections then raise exception 'OFFLINE_IDEMPOTENCY_CONFLICT'; end if;
  return private.offline_counter_replay(p_lease,p_transaction,saved.snapshot_id,p_collected,p_occurred,p_actor,p_session);
 end if;
 if jsonb_typeof(p_selections) is distinct from 'array' or jsonb_array_length(p_selections) not between 1 and 50
 then raise exception 'INVALID_OFFLINE_CART'; end if;
 for entry in select value from jsonb_array_elements(p_selections) loop
  if coalesce(entry->>'quantity','') !~ '^[1-9][0-9]?$' then raise exception 'INVALID_OFFLINE_CART'; end if;
  count_units=(entry->>'quantity')::integer;
  select * into option_row from private.offline_counter_snapshots
  where lease_id=p_lease and id=(entry->>'option_id')::uuid;
  if not found or jsonb_array_length(option_row.order_draft->'items')<>1
   or option_row.order_draft#>>'{items,0,quantity}' is distinct from '1'
   or exists(select 1 from private.offline_counter_carts where lease_id=p_lease and snapshot_id=option_row.id)
  then raise exception 'INVALID_OFFLINE_OPTION'; end if;
  if method is not null and method<>option_row.order_draft->>'payment_method' then raise exception 'INVALID_PAYMENT_METHOD'; end if;
  method=option_row.order_draft->>'payment_method';
  line=jsonb_set(option_row.order_draft#>'{items,0}','{quantity}',to_jsonb(count_units));
  lines=lines||jsonb_build_array(line);
  plan=plan||jsonb_build_array(jsonb_set(option_row.recipe_plan->0,'{ingredients}',(
   select coalesce(jsonb_agg(jsonb_set(ingredient,'{quantity}',to_jsonb((ingredient->>'quantity')::numeric*count_units)) order by position),'[]')
   from jsonb_array_elements(option_row.recipe_plan#>'{0,ingredients}') with ordinality as items(ingredient,position)
  )));
  total=total+option_row.total_minor*count_units;
  expected_lines=expected_lines||jsonb_build_array(option_row.total_minor*count_units);
  begin
   changed=changed or (public.bareeq_quote(option_row.order_draft)->>'quote_hash') is distinct from option_row.quote_hash;
  exception when raise_exception then changed=true;
  end;
 end loop;
 draft=jsonb_build_object('branch_id',lease.branch_id,'source','cashier','fulfillment','counter','payment_method',method,'items',lines);
 begin
  quote=public.bareeq_quote(draft);
  select jsonb_agg((l->>'line_minor')::bigint order by position) into actual_lines
  from jsonb_array_elements(quote->'lines') with ordinality items(l,position);
  changed=changed or actual_lines is distinct from expected_lines;
 exception when raise_exception then changed=true;
 end;
 insert into private.offline_counter_snapshots(lease_id,order_draft,quote_hash,total_minor,recipe_plan)
 values(p_lease,draft,case when changed or (quote->>'total_minor')::bigint is distinct from total then 'offline-price-conflict' else quote->>'quote_hash' end,total,plan)
 returning id into snapshot;
 insert into private.offline_counter_carts values(p_lease,p_transaction,p_selections,snapshot);
 return private.offline_counter_replay(p_lease,p_transaction,snapshot,p_collected,p_occurred,p_actor,p_session);
end $$;
revoke all on function private.offline_counter_replay_cart(uuid,uuid,jsonb,bigint,timestamptz,uuid,uuid)
 from public,anon,authenticated,service_role;
commit;
