begin;
-- Older storefront builds read branches directly and may render transfer
-- instructions before requesting a quote. Preserve the configuration in a
-- private table, then remove its public representation until checkout resumes.
create table private.suspended_checkout_payment_details (
 branch_id uuid primary key references public.branches(id),
 instapay_details text not null,
 suspended_at timestamptz not null default now()
);
alter table private.suspended_checkout_payment_details enable row level security;
revoke all on private.suspended_checkout_payment_details from public,anon,authenticated,service_role;
insert into private.suspended_checkout_payment_details(branch_id,instapay_details)
select id,instapay_details from public.branches where nullif(trim(instapay_details),'') is not null;
update public.branches set instapay_details=null where instapay_details is not null;
alter table public.branches add constraint online_checkout_paused_payment_details
 check (nullif(trim(instapay_details),'') is null);
-- Re-enable only in the future website migration: drop the temporary check,
-- restore the saved details by branch_id, and remove the private backup.
commit;
