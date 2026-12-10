begin;

create function public.bareeq_buzzer_claim_branded()
returns table(subscription jsonb, language text, token text, order_number bigint, cafe_name text, logo_url text, website_url text)
language sql security definer set search_path='' as $$
  select c.subscription, c.language, c.token, o.number, s.display_name, s.logo_url,
    coalesce(t.website_url,s.public_site_url)
  from public.bareeq_buzzer_claim() c
  join private.digital_buzzer_tokens t on t.token=c.token
  join public.orders o on o.id=t.order_id
  join public.organization_branches b on b.branch_id=o.branch_id
  left join public.organization_settings s on s.organization_id=b.organization_id
$$;

revoke all on function public.bareeq_buzzer_claim_branded() from public, anon, authenticated;
grant execute on function public.bareeq_buzzer_claim_branded() to service_role;

create function public.bareeq_buzzer_forget_expired(p_token text,p_endpoint text)
returns void language sql security definer set search_path='' as $$
  delete from private.digital_buzzer_push p
  using private.digital_buzzer_tokens t
  where p.order_id=t.order_id and t.token=p_token and p.endpoint=p_endpoint
$$;
revoke all on function public.bareeq_buzzer_forget_expired(text,text) from public,anon,authenticated;
grant execute on function public.bareeq_buzzer_forget_expired(text,text) to service_role;

commit;
