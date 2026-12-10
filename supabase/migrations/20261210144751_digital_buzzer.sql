begin;

alter table public.orders
  add column preparation_status text check (preparation_status in ('preparing','ready','collected','cancelled')),
  add column preparation_ready_at timestamptz,
  add column preparation_collected_at timestamptz,
  add column preparation_ready_by uuid references auth.users(id),
  add column preparation_collected_by uuid references auth.users(id);

create index orders_buzzer_active on public.orders(branch_id,created_at)
  where preparation_status in ('preparing','ready');
create index orders_buzzer_collected on public.orders(branch_id,preparation_collected_at)
  where preparation_status='collected';

create table private.digital_buzzer_settings (
  organization_id uuid primary key references public.organizations(id),
  enabled boolean not null default true,
  print_qr boolean not null default true,
  sound boolean not null default true,
  push boolean not null default true,
  order_types text[] not null default array['dine_in','takeaway','counter'],
  check (order_types <@ array['dine_in','takeaway','counter'] and array_position(order_types,null) is null)
);
create table private.digital_buzzer_tokens (
  order_id uuid primary key references public.orders(id),
  token text not null unique default replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),
  website_url text,
  expires_at timestamptz not null default now()+interval '24 hours'
);
create table private.digital_buzzer_push (
  order_id uuid not null references private.digital_buzzer_tokens(order_id) on delete cascade,
  endpoint text not null,
  subscription jsonb not null,
  language text not null check(language in ('ar','en')),
  attempted_at timestamptz,
  primary key(order_id,endpoint)
);
create index digital_buzzer_expiry on private.digital_buzzer_tokens(expires_at);
alter table private.digital_buzzer_settings enable row level security;
alter table private.digital_buzzer_tokens enable row level security;
alter table private.digital_buzzer_push enable row level security;
revoke all on private.digital_buzzer_settings,private.digital_buzzer_tokens,private.digital_buzzer_push from public,anon,authenticated;

-- The payment insert participates in the existing checkout transaction.
create function private.digital_buzzer_start() returns trigger language plpgsql security definer set search_path='' as $$
declare target public.orders; settings private.digital_buzzer_settings; org uuid;
begin
  if new.status <> 'collected' then return new; end if;
  select * into target from public.orders where id=new.order_id;
  if target.source <> 'cashier' or target.status <> 'completed' or target.fulfillment not in ('dine_in','takeaway','counter') then return new; end if;
  select organization_id into org from public.organization_branches where branch_id=target.branch_id and active;
  if org is null then return new; end if;
  select * into settings from private.digital_buzzer_settings where organization_id=org;
  if not coalesce(settings.enabled,true) or not (target.fulfillment=any(coalesce(settings.order_types,array['dine_in','takeaway','counter']))) then return new; end if;
  insert into private.digital_buzzer_tokens(order_id,website_url)
    values(target.id,(select public_site_url from public.organization_settings where organization_id=org))
    on conflict(order_id) do nothing;
  if found then
    update public.orders set preparation_status='preparing' where id=target.id;
    insert into public.order_events(order_id,actor_id,event,new_state) values(target.id,target.created_by,'preparation.preparing','preparing');
  end if;
  return new;
end $$;
create trigger digital_buzzer_start after insert on public.payments for each row execute function private.digital_buzzer_start();

create function private.digital_buzzer_status_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare secret text;
begin
  if new.preparation_status is not distinct from old.preparation_status then return new; end if;
  if new.preparation_status in ('collected','cancelled') then delete from private.digital_buzzer_push where order_id=new.id; end if;
  -- Broadcast only an invalidation hint to a capability-derived topic. State
  -- comes from the token-validated endpoint, never from the broadcast.
  select token into secret from private.digital_buzzer_tokens where order_id=new.id and expires_at>now();
  if secret is not null and to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    begin
      execute 'select realtime.send($1,$2,$3,false)' using '{}'::jsonb,'changed','buzzer:'||encode(sha256(convert_to(secret||':signal','UTF8')),'hex');
    exception when others then null; -- The polling fallback still reads committed state.
    end;
  end if;
  return new;
end $$;
create trigger digital_buzzer_status_changed after update on public.orders for each row execute function private.digital_buzzer_status_changed();

create function private.digital_buzzer_cancel() returns trigger language plpgsql set search_path='' as $$
begin
  if new.status in ('cancelled','payment_rejected') and old.preparation_status is not null and old.preparation_status<>'collected' then new.preparation_status='cancelled'; end if;
  return new;
end $$;
create trigger digital_buzzer_cancel before update of status on public.orders for each row execute function private.digital_buzzer_cancel();

create function public.bareeq_buzzer_staff(p_order uuid,p_user uuid,p_session uuid,p_next text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target public.orders; previous text; output jsonb; public_url text; print_qr boolean; secret text;
begin
  if coalesce(public.bareeq_staff(p_user,p_session),'') not in ('founder','cashier') then raise exception 'FORBIDDEN'; end if;
  select * into target from public.orders where id=p_order and private.order_branch_member(p_user,branch_id) for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if p_next='details' then
    select jsonb_build_object(
      'readyBy', coalesce(nullif(r.full_name,''),rs.user_code),
      'collectedBy', coalesce(nullif(c.full_name,''),cs.user_code),
      'timezone',branch.timezone
    ) into output
    from public.organization_branches b
    join public.branches branch on branch.id=b.branch_id
    left join public.organization_memberships r on r.organization_id=b.organization_id and r.user_id=target.preparation_ready_by
    left join public.organization_memberships c on c.organization_id=b.organization_id and c.user_id=target.preparation_collected_by
    left join public.staff_roles rs on rs.user_id=r.user_id
    left join public.staff_roles cs on cs.user_id=c.user_id
    where b.branch_id=target.branch_id;
    return output;
  end if;
  if p_next is not null and p_next<>'checkout_receipt' then
    if p_next not in ('ready','collected') or target.preparation_status is null then raise exception 'INVALID_TRANSITION'; end if;
    if target.preparation_status=p_next then return jsonb_build_object('status',p_next,'changed',false); end if;
    previous:=target.preparation_status;
    if not ((previous='preparing' and p_next='ready') or (previous='ready' and p_next='collected')) then raise exception 'INVALID_TRANSITION'; end if;
    update public.orders set preparation_status=p_next,
      preparation_ready_at=case when p_next='ready' then now() else preparation_ready_at end,
      preparation_ready_by=case when p_next='ready' then p_user else preparation_ready_by end,
      preparation_collected_at=case when p_next='collected' then now() else preparation_collected_at end,
      preparation_collected_by=case when p_next='collected' then p_user else preparation_collected_by end
    where id=p_order;
    insert into public.order_events(order_id,actor_id,event,previous_state,new_state) values(p_order,p_user,'preparation.'||p_next,previous,p_next);
    return jsonb_build_object('status',p_next,'changed',true);
  end if;
  select os.public_site_url,coalesce(s.print_qr,true) and coalesce(s.enabled,true)
    and target.fulfillment=any(coalesce(s.order_types,array['dine_in','takeaway','counter'])) into public_url,print_qr
    from public.organization_branches b left join public.organization_settings os using(organization_id)
    left join private.digital_buzzer_settings s using(organization_id) where b.branch_id=target.branch_id and b.active;
  if not found then return jsonb_build_object('state','unavailable'); end if;
  if not coalesce(print_qr,false) then return jsonb_build_object('state','not_applicable'); end if;
  if target.preparation_status is null then
    -- Recover an eligible paid counter order on reprint only. The order lock
    -- above serializes retries. Expiry stays tied to the original sale.
    if p_next='checkout_receipt' then return jsonb_build_object('state','unavailable'); end if;
    if target.source<>'cashier' or target.status<>'completed'
      or target.created_at<=now()-interval '24 hours'
      or not exists(select 1 from public.payments p where p.order_id=target.id and p.status='collected')
    then return jsonb_build_object('state','not_applicable'); end if;
    if public_url is null or public_url !~ '^https://[^/[:space:]?#]+' then
      return jsonb_build_object('state','unavailable');
    end if;
    insert into private.digital_buzzer_tokens(order_id,website_url,expires_at)
      values(target.id,public_url,target.created_at+interval '24 hours')
      on conflict(order_id) do nothing;
    update public.orders set preparation_status='preparing' where id=target.id;
    insert into public.order_events(order_id,actor_id,event,new_state)
      values(target.id,p_user,'preparation.tracking_recovered','preparing');
  end if;
  select t.token,coalesce(t.website_url,public_url) into secret,public_url
    from private.digital_buzzer_tokens t where t.order_id=p_order and t.expires_at>now();
  if public_url is null or public_url !~ '^https://[^/[:space:]?#]+' then
    return jsonb_build_object('state','unavailable');
  end if;
  return jsonb_build_object('state','ready','token',secret,
    'url',rtrim(split_part(split_part(public_url,'#',1),'?',1),'/')||'/track-order/'||secret);
end $$;

create function public.bareeq_buzzer_public(p_token text,p_subscription jsonb default null,p_language text default 'en') returns jsonb
language plpgsql security definer set search_path='' as $$
declare target record;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select o.id,o.number,o.preparation_status,b.name,coalesce(s.sound,true) sound,coalesce(s.push,true) push into target
    from private.digital_buzzer_tokens t join public.orders o on o.id=t.order_id join public.branches b on b.id=o.branch_id
    join public.organization_branches ob on ob.branch_id=b.id and ob.active
    join public.organizations org on org.id=ob.organization_id and org.status='active'
    left join private.digital_buzzer_settings s on s.organization_id=ob.organization_id
    where t.token=p_token and t.expires_at>now() and coalesce(s.enabled,true) for share of o;
  if not found then return null; end if;
  if p_subscription is not null then
    if not target.push or target.preparation_status<>'preparing' then raise exception 'INVALID_TRANSITION'; end if;
    perform pg_advisory_xact_lock(hashtextextended(target.id::text,0));
    if (select count(*) from private.digital_buzzer_push where order_id=target.id)>=10
      and not exists(select 1 from private.digital_buzzer_push where order_id=target.id and endpoint=p_subscription->>'endpoint')
    then raise exception 'SUBSCRIPTION_LIMIT'; end if;
    insert into private.digital_buzzer_push(order_id,endpoint,subscription,language)
    values(target.id,p_subscription->>'endpoint',p_subscription,p_language)
    on conflict(order_id,endpoint) do update set subscription=excluded.subscription,language=excluded.language;
  end if;
  return jsonb_build_object('number',target.number,'status',target.preparation_status,'branch',target.name,'sound',target.sound,'push',target.push);
end $$;

create function public.bareeq_buzzer_claim() returns table(subscription jsonb, language text, token text)
language sql security definer set search_path='' as $$
  with due as (
    select p.order_id,p.endpoint,t.token from private.digital_buzzer_push p
    join private.digital_buzzer_tokens t using(order_id) join public.orders o on o.id=p.order_id
    join public.organization_branches b on b.branch_id=o.branch_id and b.active
    left join private.digital_buzzer_settings s using(organization_id)
    where p.attempted_at is null and t.expires_at>now() and o.preparation_status='ready' and coalesce(s.enabled,true) and coalesce(s.push,true)
    order by p.order_id,p.endpoint limit 30 for update of p skip locked
  ) update private.digital_buzzer_push p set attempted_at=now() from due
    where p.order_id=due.order_id and p.endpoint=due.endpoint returning p.subscription,p.language,due.token
$$;

create function public.bareeq_buzzer_settings(p_user uuid,p_session uuid,p_org uuid,p_settings jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result private.digital_buzzer_settings;
begin
  if public.bareeq_staff(p_user,p_session) is distinct from 'founder' or not exists (
    select 1 from public.organization_memberships m where m.organization_id=p_org and m.user_id=p_user and m.active and m.role='owner'
  ) then raise exception 'FORBIDDEN'; end if;
  if p_settings is not null then
    perform private.inventory_keys(p_settings,array['enabled','print_qr','sound','push','order_types']);
    if jsonb_typeof(p_settings->'enabled') is distinct from 'boolean'
      or jsonb_typeof(p_settings->'print_qr') is distinct from 'boolean'
      or jsonb_typeof(p_settings->'sound') is distinct from 'boolean'
      or jsonb_typeof(p_settings->'push') is distinct from 'boolean'
      or jsonb_typeof(p_settings->'order_types') is distinct from 'array'
    then raise exception 'INVALID_SETTINGS'; end if;
    insert into private.digital_buzzer_settings values(p_org,(p_settings->>'enabled')::boolean,(p_settings->>'print_qr')::boolean,
      (p_settings->>'sound')::boolean,(p_settings->>'push')::boolean,array(select jsonb_array_elements_text(p_settings->'order_types')))
    on conflict(organization_id) do update set enabled=excluded.enabled,print_qr=excluded.print_qr,sound=excluded.sound,push=excluded.push,order_types=excluded.order_types;
    insert into public.organization_audit_events(organization_id,actor_id,event,after_value) values(p_org,p_user,'digital_buzzer.settings',p_settings);
  end if;
  select * into result from private.digital_buzzer_settings where organization_id=p_org;
  return case when found then to_jsonb(result)-'organization_id' else jsonb_build_object('enabled',true,'print_qr',true,'sound',true,'push',true,'order_types',array['dine_in','takeaway','counter']) end;
end $$;

create function public.bareeq_buzzer_cleanup() returns void language sql security definer set search_path='' as $$
  delete from private.digital_buzzer_tokens where expires_at <= now()
$$;
create function public.bareeq_buzzer_queue(p_user uuid,p_session uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare output jsonb;
begin
  if coalesce(public.bareeq_staff(p_user,p_session),'') not in ('founder','cashier') then raise exception 'FORBIDDEN'; end if;
  select coalesce(jsonb_agg(to_jsonb(o)||jsonb_build_object(
    'order_items',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object(
      'order_item_modifiers',(select coalesce(jsonb_agg(to_jsonb(m)), '[]') from public.order_item_modifiers m where m.item_id=i.id)
    ) order by i.id), '[]') from public.order_items i where i.order_id=o.id),
    'payments',to_jsonb(p),'branches',jsonb_build_object('name',b.name),'timezone',b.timezone
  ) order by o.created_at), '[]') into output
  from public.organization_branches ob
  join public.branches b on b.id=ob.branch_id
  join public.orders o on o.branch_id=b.id
  join public.payments p on p.order_id=o.id
  where private.order_branch_member(p_user,b.id)
    and (o.preparation_status in ('preparing','ready') or
      (o.preparation_status='collected' and o.preparation_collected_at>=date_trunc('day',now(),b.timezone)));
  return output;
end $$;
revoke all on function public.bareeq_buzzer_queue(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bareeq_buzzer_queue(uuid,uuid) to service_role;
revoke all on function public.bareeq_buzzer_staff(uuid,uuid,uuid,text),public.bareeq_buzzer_public(text,jsonb,text),public.bareeq_buzzer_claim(),public.bareeq_buzzer_settings(uuid,uuid,uuid,jsonb),public.bareeq_buzzer_cleanup() from public,anon,authenticated;
grant execute on function public.bareeq_buzzer_staff(uuid,uuid,uuid,text),public.bareeq_buzzer_public(text,jsonb,text),public.bareeq_buzzer_claim(),public.bareeq_buzzer_settings(uuid,uuid,uuid,jsonb),public.bareeq_buzzer_cleanup() to service_role;
revoke all on function private.digital_buzzer_start(),private.digital_buzzer_status_changed(),private.digital_buzzer_cancel() from public,anon,authenticated;
commit;
