import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('collections use confirmed payments and Cairo payment day, not order status/date', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const branch = '20000000-0000-4000-8000-000000000001';
  const owner = '10000000-0000-4000-8000-000000000001';
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.branches(id uuid primary key, timezone text);
    create table public.orders(id uuid primary key,branch_id uuid,source text,status text,payment_method text,fulfillment text,total_minor bigint,created_at timestamptz);
    create table public.payments(order_id uuid,method text,status text,amount_minor bigint,verified_at timestamptz);
    create table public.order_items(order_id uuid,product_name text,quantity int,line_minor bigint);
    create function public.bareeq_staff(p_user uuid,p_session uuid) returns text language sql as $$select case when p_user='${owner}'::uuid then 'founder' else 'cashier' end$$;
    insert into public.branches values('${branch}','Africa/Cairo');`);
  await db.exec(
    fs.readFileSync(
      'supabase/migrations/20261203033043_confirmed_collections_only.sql',
      'utf8',
    ),
  );
  async function payment(
    id,
    method,
    status,
    amount,
    timestamp,
    orderStatus = 'new',
  ) {
    const uuid = `50000000-0000-4000-8000-${String(id).padStart(12, '0')}`;
    await db.query(
      "insert into public.orders values($1,$2,'web',$3,$4,'takeaway',$5,'2026-11-28T12:00:00Z')",
      [uuid, branch, orderStatus, method, amount],
    );
    await db.query('insert into public.payments values($1,$2,$3,$4,$5)', [
      uuid,
      method,
      status,
      amount,
      timestamp,
    ]);
  }
  await payment(1, 'cash', 'unpaid', 90000, null);
  await payment(
    2,
    'instapay',
    'pending',
    80000,
    '2026-11-30T10:00:00Z',
    'awaiting_payment_verification',
  );
  await payment(
    3,
    'cash',
    'collected',
    10000,
    '2026-11-29T22:00:00Z',
    'completed',
  );
  await payment(
    4,
    'card',
    'collected',
    20000,
    '2026-11-30T21:59:59Z',
    'completed',
  );
  await payment(5, 'instapay', 'verified', 30000, '2026-11-30T14:00:00Z');
  await payment(
    6,
    'cash',
    'collected',
    40000,
    '2026-11-30T22:00:00Z',
    'completed',
  );
  await payment(
    7,
    'cash',
    'collected',
    5000,
    '2026-11-30T12:00:00Z',
    'cancelled',
  );
  await payment(
    8,
    'cash',
    'unpaid',
    70000,
    '2026-11-30T12:00:00Z',
    'completed',
  );
  const result = await db.query(
    'select public.bareeq_report($1,$2,$3,$3) report',
    ['2026-11-30', branch, owner],
  );
  const report = result.rows[0].report;
  assert.equal(report.collected_minor, 65000);
  assert.equal(report.collected_cash_minor, 15000);
  assert.equal(report.collected_card_minor, 20000);
  assert.equal(report.collected_instapay_minor, 30000);
  assert.equal(
    report.collected_minor,
    report.collected_cash_minor +
      report.collected_card_minor +
      report.collected_instapay_minor,
  );
  await assert.rejects(
    db.query('select public.bareeq_report($1,$2,$3,$3)', [
      '2026-11-30',
      branch,
      branch,
    ]),
    /FORBIDDEN/,
  );
});
