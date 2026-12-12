begin;

create function public.bareeq_buzzer_public_by_number(p_number bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare target record;
begin
  if p_number is null or p_number <= 0 then return null; end if;
  select o.number, o.preparation_status, b.name, coalesce(s.sound, true) sound
    into target
    from private.digital_buzzer_tokens t
    join public.orders o on o.id = t.order_id
    join public.branches b on b.id = o.branch_id
    join public.organization_branches ob on ob.branch_id = b.id and ob.active
    join public.organizations org on org.id = ob.organization_id and org.status = 'active'
    left join private.digital_buzzer_settings s on s.organization_id = ob.organization_id
    where o.number = p_number
      and t.expires_at > now()
      and coalesce(s.enabled, true)
    order by o.created_at desc
    limit 1;
  if not found then return null; end if;
  return jsonb_build_object(
    'number', target.number,
    'status', target.preparation_status,
    'branch', target.name,
    'sound', target.sound,
    'push', false
  );
end $$;

revoke all on function public.bareeq_buzzer_public_by_number(bigint) from public, anon, authenticated;
grant execute on function public.bareeq_buzzer_public_by_number(bigint) to service_role;

commit;
