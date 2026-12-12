import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { inventoryDatabase, ids } from './helpers/inventory-database.mjs';

test('stock entry conversions, costing, permissions and physical adjustments', async (t) => {
  const { db, org, asUser, command } = await inventoryDatabase();
  t.after(() => db.close());
  await db.exec(
    fs.readFileSync(
      'supabase/migrations/20261204124328_stock_entry_units.sql',
      'utf8',
    ),
  );
  const beans = await command('item.save', {
    sku: 'coffee',
    name: 'Beans',
    base_unit: 'g',
  });
  const cups = await command('item.save', {
    sku: 'cups',
    name: 'Cups',
    base_unit: 'piece',
  });
  const milk = await command('item.save', {
    sku: 'milk',
    name: 'Milk',
    base_unit: 'ml',
  });
  const lids = await command('item.save', {
    sku: 'lids',
    name: 'Lids',
    base_unit: 'piece',
  });
  const run = (action, p, key = crypto.randomUUID(), user = ids.owner) =>
    asUser(
      user,
      async () =>
        (
          await db.query('select public.stock_entry($1,$2,$3,$4) result', [
            org,
            action,
            key,
            JSON.stringify(p),
          ])
        ).rows[0].result,
    );
  const payload = {
    branch_id: ids.branch,
    item_id: beans.id,
    quantity: '2',
    unit_id: 'kg',
    unit_cost_minor: '100000',
    reason: 'Initial count',
    confirmed: true,
  };
  const lidsOpening = {
    ...payload,
    item_id: lids.id,
    unit_id: 'piece',
    quantity: '100',
    unit_cost_minor: '0.25',
  };
  await assert.rejects(
    run('opening', { ...lidsOpening, quantity: '100.5' }),
    /INVALID_QUANTITY/,
  );
  await assert.rejects(
    run('opening', { ...lidsOpening, quantity: '0' }),
    /OPENING_STOCK_ALREADY_RECORDED_OR_INVALID/,
  );
  const lidsResult = await run('opening', lidsOpening);
  assert.equal(Number(lidsResult.quantity_change), 100);
  assert.equal(Number(lidsResult.value_change_minor), 25);
  const key = crypto.randomUUID();
  const opening = await run('opening', payload, key);
  assert.equal(Number(opening.quantity_change), 2000);
  assert.equal(Number(opening.value_change_minor), 200000);
  assert.deepEqual(await run('opening', payload, key), opening);
  await assert.rejects(run('opening', payload), /OPENING_STOCK/);
  await assert.rejects(
    run('opening', { ...payload, item_id: milk.id, unit_id: 'kg' }),
    /INCOMPATIBLE_UNIT/,
  );
  await assert.rejects(
    run(
      'opening',
      { ...payload, item_id: milk.id, unit_id: 'l' },
      crypto.randomUUID(),
      ids.cashier,
    ),
    /FORBIDDEN/,
  );
  assert.equal(
    Number(
      (await run('opening', { ...payload, item_id: milk.id, unit_id: 'l' }))
        .quantity_change,
    ),
    2000,
  );
  assert.equal(
    Number(
      (
        await run('opening', {
          ...payload,
          item_id: cups.id,
          unit_id: 'piece',
          pack_size: '500',
        })
      ).quantity_change,
    ),
    1000,
  );
  const waste = {
    branch_id: ids.branch,
    item_id: beans.id,
    quantity: '0.25',
    unit_id: 'kg',
    reason: 'spillage',
    notes: 'Test',
    confirmed: true,
  };
  const discarded = await run('waste', waste);
  assert.equal(Number(discarded.quantity_change), -250);
  assert.equal(Number(discarded.value_change_minor), -25000);
  await assert.rejects(
    run('waste', { ...waste, quantity: '2' }),
    /INSUFFICIENT_STOCK/,
  );
  await assert.rejects(
    run('waste', { ...waste, quantity: '-1' }),
    /INVALID_QUANTITY/,
  );
  await assert.rejects(
    run('waste', { ...waste, confirmed: false }),
    /CONFIRMATION_REQUIRED/,
  );
  const counted = {
    branch_id: ids.branch,
    item_id: beans.id,
    quantity: '1.5',
    unit_id: 'kg',
    expected_quantity: '1750',
    expected_value_minor: '175000',
    reason: 'Physical check',
    confirmed: true,
  };
  const adjusted = await run('adjustment', counted);
  assert.equal(Number(adjusted.quantity_change), -250);
  assert.equal(Number(adjusted.value_change_minor), -25000);
  await assert.rejects(run('adjustment', counted), /STOCK_CHANGED/);
  const added = await run('adjustment', {
    ...counted,
    quantity: '1.6',
    expected_quantity: '1500',
    expected_value_minor: '150000',
  });
  assert.equal(Number(added.value_change_minor), 10000);
  await assert.rejects(
    db.exec("update public.stock_movements set reason='changed'"),
    /IMMUTABLE/,
  );
  const sums = (
    await db.query(
      'select sum(quantity_change) qty,sum(value_change_minor) val from public.stock_movements where item_id=$1',
      [beans.id],
    )
  ).rows[0];
  assert.equal(Number(sums.qty), 1600);
  assert.equal(Number(sums.val), 160000);
  // Separate request keys for the same branch/item must not create a second
  // opening, even when submitted without waiting for the first response.
  const secondBranch = { ...payload, branch_id: ids.branch2 };
  const attempts = await asUser(ids.owner, () =>
    Promise.allSettled([
      db.query('select public.stock_entry($1,$2,$3,$4)', [
        org,
        'opening',
        crypto.randomUUID(),
        JSON.stringify(secondBranch),
      ]),
      db.query('select public.stock_entry($1,$2,$3,$4)', [
        org,
        'opening',
        crypto.randomUUID(),
        JSON.stringify(secondBranch),
      ]),
    ]),
  );
  assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(attempts.filter((x) => x.status === 'rejected').length, 1);
  assert.equal(
    Number(
      (
        await db.query(
          "select count(*) n from public.stock_movements where item_id=$1 and branch_id=$2 and kind='opening'",
          [beans.id, ids.branch2],
        )
      ).rows[0].n,
    ),
    1,
  );
  await assert.rejects(
    run('waste', { ...waste, branch_id: ids.otherBranch }),
    /FORBIDDEN/,
  );
});

test('inventory and procurement transactions', async (t) => {
  const { db, org, asUser, command } = await inventoryDatabase();
  t.after(() => db.close());
  const item = (sku, base_unit = 'g') =>
    command('item.save', {
      sku,
      name: sku,
      base_unit,
      minimum_quantity: '100',
    });
  const beans = await item('Beans'),
    milk = await item('Milk', 'ml'),
    cups = await item('Cups', 'piece');
  const vendor = await command('vendor.save', { name: 'Vendor A' }),
    otherVendor = await command('vendor.save', { name: 'Vendor B' });
  const associate = (
    vendor_id,
    item_id,
    unit_id,
    pack_size = '1',
    cost = '100000',
  ) =>
    command('vendor_item.save', {
      vendor_id,
      item_id,
      unit_id,
      pack_size,
      purchase_label: 'Pack',
      quoted_cost_minor: cost,
    });
  await associate(vendor.id, beans.id, 'kg');
  await associate(otherVendor.id, beans.id, 'kg');
  await associate(vendor.id, milk.id, 'l');
  await associate(vendor.id, cups.id, 'piece', '500');
  await t.test(
    'piece thresholds, supplier packs and draft quantities are validated by PostgreSQL',
    async () => {
      await assert.rejects(
        command('item.save', {
          sku: 'invalid-pieces',
          name: 'Invalid pieces',
          base_unit: 'piece',
          minimum_quantity: '0.5',
        }),
        /whole_pieces_required_threshold/i,
      );
      await assert.rejects(
        associate(otherVendor.id, cups.id, 'piece', '0.5'),
        /whole_pieces_required_pack/i,
      );
      await assert.rejects(
        command('purchase.create', {
          branch_id: ids.branch,
          vendor_id: vendor.id,
          items: [
            { item_id: cups.id, quantity: '0.001', unit_cost_minor: '100' },
          ],
        }),
        /whole_pieces_required_purchase/i,
      );
      const result = await command('purchase.create', {
        branch_id: ids.branch,
        vendor_id: vendor.id,
        items: [{ item_id: cups.id, quantity: '0.5', unit_cost_minor: '100' }],
      });
      assert.ok(result.id);
      await command('purchase.cancel', { id: result.id });
    },
  );
  const balance = async (id) =>
    (
      await db.query(
        'select * from public.stock_balances where organization_id=$1 and branch_id=$2 and item_id=$3',
        [org, ids.branch, id],
      )
    ).rows[0];
  const create = (items) =>
    command('purchase.create', {
      branch_id: ids.branch,
      vendor_id: vendor.id,
      items,
    });
  const buy = async (items) => {
    const po = await create(items);
    await command('purchase.order', { id: po.id });
    return po;
  };
  await t.test(
    'purchase draft rejects invalid quantities, negative prices and excessive discounts atomically',
    async () => {
      const before = Number(
        (await db.query('select count(*) n from public.purchases')).rows[0].n,
      );
      const line = {
        item_id: beans.id,
        quantity: '1',
        unit_cost_minor: '1000',
      };
      for (const invalid of [
        { ...line, quantity: '0' },
        { ...line, quantity: '-1' },
        { ...line, unit_cost_minor: '-1' },
        { ...line, discount_minor: '1001' },
        { ...line, tax_minor: '-1' },
      ])
        await assert.rejects(create([invalid]));
      assert.equal(
        Number(
          (await db.query('select count(*) n from public.purchases')).rows[0].n,
        ),
        before,
      );
    },
  );
  await t.test(
    'unit dimensions and numeric constraints reject invalid input',
    async () => {
      await assert.rejects(
        associate(vendor.id, beans.id, 'l'),
        /INCOMPATIBLE_UNIT/,
      );
      await assert.rejects(
        associate(vendor.id, beans.id, 'kg', '0'),
        /VERSION_CONFLICT|check constraint/,
      );
      await assert.rejects(item('Bad', 'kg'), /check constraint/);
      await assert.rejects(
        command('item.save', {
          sku: 'Bad minimum',
          name: 'Bad',
          base_unit: 'g',
          minimum_quantity: 'NaN',
        }),
        /INVALID_NUMBER/,
      );
      assert.equal(
        (
          await db.query(
            'select count(*)::int n from public.vendor_items where item_id=$1',
            [beans.id],
          )
        ).rows[0].n,
        2,
      );
    },
  );
  await t.test(
    'opening stock is a ledger transaction and is recorded once',
    async () => {
      const p = {
        branch_id: ids.branch,
        item_id: beans.id,
        quantity: '10000',
        unit_cost_minor: '80',
        reason: 'Opening physical count',
      };
      const key = crypto.randomUUID();
      const first = await command('opening', p, { key });
      assert.deepEqual(await command('opening', p, { key }), first);
      await assert.rejects(
        command('opening', { ...p, quantity: '20000' }, { key }),
        /IDEMPOTENCY_CONFLICT/,
      );
      await assert.rejects(command('opening', p), /OPENING_STOCK_ALREADY/);
      assert.equal((await balance(beans.id)).quantity, '10000.000000');
      assert.equal((await balance(beans.id)).value_minor, '800000.000000');
    },
  );
  let po;
  await t.test(
    'draft and ordered purchases do not affect stock; vendor association is mandatory',
    async () => {
      await assert.rejects(
        create([
          {
            item_id: (await item('Unlinked')).id,
            quantity: '1',
            unit_cost_minor: '100',
          },
        ]),
        /VENDOR_ITEM_REQUIRED/,
      );
      po = await create([
        { item_id: beans.id, quantity: '10', unit_cost_minor: '100000' },
      ]);
      assert.equal(po.total_minor, 1000000);
      assert.equal((await balance(beans.id)).quantity, '10000.000000');
      await assert.rejects(
        command('purchase.receive', {
          id: po.id,
          items: [{ item_id: beans.id, quantity: '1' }],
        }),
        /INVALID_TRANSITION/,
      );
      await command('purchase.order', { id: po.id });
      assert.equal((await balance(beans.id)).quantity, '10000.000000');
    },
  );
  await t.test(
    'partial receiving converts kilograms and cannot duplicate a receipt',
    async () => {
      const p = { id: po.id, items: [{ item_id: beans.id, quantity: '8' }] },
        key = crypto.randomUUID();
      const receipt = await command('purchase.receive', p, { key });
      assert.deepEqual(await command('purchase.receive', p, { key }), receipt);
      assert.equal((await balance(beans.id)).quantity, '18000.000000');
      assert.equal((await balance(beans.id)).value_minor, '1600000.000000');
      assert.equal(
        (
          await db.query('select status from public.purchases where id=$1', [
            po.id,
          ])
        ).rows[0].status,
        'partially_received',
      );
      await assert.rejects(
        command('purchase.receive', {
          id: po.id,
          items: [{ item_id: beans.id, quantity: '3' }],
        }),
        /INVALID_RECEIVED_QUANTITY/,
      );
    },
  );
  await t.test(
    'completion establishes moving weighted average and immutable supplier cost',
    async () => {
      const link = (
        await db.query(
          'select * from public.vendor_items where vendor_id=$1 and item_id=$2',
          [vendor.id, beans.id],
        )
      ).rows[0];
      await command('vendor_item.save', {
        vendor_id: vendor.id,
        item_id: beans.id,
        version: link.version,
        purchase_label: 'kg new price',
        unit_id: 'kg',
        pack_size: '1',
        quoted_cost_minor: '200000',
      });
      await command('purchase.receive', {
        id: po.id,
        items: [{ item_id: beans.id, quantity: '2' }],
      });
      assert.equal((await balance(beans.id)).quantity, '20000.000000');
      assert.equal((await balance(beans.id)).value_minor, '1800000.000000');
      await command('waste', {
        branch_id: ids.branch,
        item_id: beans.id,
        quantity: '18',
        reason: 'Calibration',
      });
      assert.equal((await balance(beans.id)).value_minor, '1798380.000000');
      const line = (
        await db.query(
          'select * from public.purchase_items where purchase_id=$1',
          [po.id],
        )
      ).rows[0];
      assert.equal(line.unit_cost_minor, '100000.000000');
      assert.equal(line.purchase_label, 'Pack');
    },
  );
  await t.test(
    'liters and 500-piece cartons convert correctly; discount, tax and freight reconcile',
    async () => {
      const doc = await command('purchase.create', {
        branch_id: ids.branch,
        vendor_id: vendor.id,
        additional_cost_minor: '300',
        items: [
          {
            item_id: milk.id,
            quantity: '2',
            unit_cost_minor: '5000',
            discount_minor: '100',
            tax_minor: '200',
          },
          { item_id: cups.id, quantity: '1', unit_cost_minor: '1000' },
        ],
      });
      assert.equal(doc.total_minor, 11400);
      await command('purchase.order', { id: doc.id });
      await command('purchase.receive', {
        id: doc.id,
        items: [
          { item_id: milk.id, quantity: '2' },
          { item_id: cups.id, quantity: '1' },
        ],
      });
      assert.equal((await balance(milk.id)).quantity, '2000.000000');
      assert.equal((await balance(cups.id)).quantity, '500.000000');
      const costs = await db.query(
        'select sum(value_minor)::text n from public.purchase_receipt_items where receipt_id in (select id from public.purchase_receipts where purchase_id=$1)',
        [doc.id],
      );
      assert.equal(costs.rows[0].n, '11400.000000');
    },
  );
  await t.test(
    'a bad line rolls back the entire receiving transaction',
    async () => {
      const doc = await buy([
        { item_id: milk.id, quantity: '1', unit_cost_minor: '5000' },
        { item_id: cups.id, quantity: '1', unit_cost_minor: '1000' },
      ]);
      const beforeMilk = await balance(milk.id),
        beforeCups = await balance(cups.id);
      await assert.rejects(
        command('purchase.receive', {
          id: doc.id,
          items: [
            { item_id: milk.id, quantity: '1' },
            { item_id: cups.id, quantity: '2' },
          ],
        }),
        /INVALID_RECEIVED_QUANTITY/,
      );
      assert.deepEqual(await balance(milk.id), beforeMilk);
      assert.deepEqual(await balance(cups.id), beforeCups);
      assert.equal(
        (
          await db.query(
            'select count(*)::int n from public.purchase_receipts where purchase_id=$1',
            [doc.id],
          )
        ).rows[0].n,
        0,
      );
      await command('purchase.cancel', { id: doc.id });
      await assert.rejects(
        command('purchase.receive', {
          id: doc.id,
          items: [{ item_id: milk.id, quantity: '1' }],
        }),
        /INVALID_TRANSITION/,
      );
    },
  );
  await t.test(
    'purchase return is compensating movement, has capped quantities and preserves history',
    async () => {
      const ri = (
        await db.query(
          'select ri.* from public.purchase_receipt_items ri join public.purchase_items pi on pi.id=ri.purchase_item_id where pi.purchase_id=$1 order by ri.quantity desc',
          [po.id],
        )
      ).rows[0];
      const before = Number((await balance(beans.id)).quantity);
      const p = {
          receipt_item_id: ri.id,
          quantity: '1',
          reason: 'Damaged shipment',
        },
        key = crypto.randomUUID();
      const first = await command('purchase.return', p, { key });
      assert.deepEqual(await command('purchase.return', p, { key }), first);
      assert.equal(Number((await balance(beans.id)).quantity), before - 1000);
      await assert.rejects(
        command('purchase.return', { ...p, quantity: '8' }),
        /INVALID_RETURN_QUANTITY/,
      );
      assert.equal(
        (
          await db.query(
            'select vendor_credit_minor from public.purchase_returns where id=$1',
            [first.id],
          )
        ).rows[0].vendor_credit_minor,
        '100000.000000',
      );
      await assert.rejects(
        db.exec("update public.stock_movements set reason='Changed'"),
        /IMMUTABLE/,
      );
      await assert.rejects(
        db.exec('delete from public.purchase_receipt_items'),
        /IMMUTABLE/,
      );
    },
  );
  await t.test(
    'shortages, forged stock totals and privileged direct writes are rejected',
    async () => {
      await assert.rejects(
        command('waste', {
          branch_id: ids.branch,
          item_id: beans.id,
          quantity: '999999',
          reason: 'Invalid',
        }),
        /INSUFFICIENT_STOCK/,
      );
      await assert.rejects(
        command('opening', {
          branch_id: ids.branch,
          item_id: beans.id,
          quantity: '1',
          unit_cost_minor: '1',
          reason: 'Bad',
          balance: '10000',
        }),
        /INVALID_FIELDS/,
      );
      await asUser(ids.owner, () =>
        assert.rejects(
          db.exec('update public.stock_balances set quantity=999'),
          /permission denied/,
        ),
      );
      await assert.rejects(
        command(
          'item.save',
          { sku: 'Escalation', name: 'Forged', base_unit: 'g' },
          { user: ids.cashier },
        ),
        /FORBIDDEN/,
      );
      await asUser(ids.cashier, async () =>
        assert.equal(
          (await db.query('select * from public.stock_balances')).rows.length,
          0,
        ),
      );
    },
  );
  await t.test(
    'tenant and branch permissions apply to RPCs and table reads',
    async () => {
      const foreign = await command(
        'item.save',
        { sku: 'Other beans', name: 'Other beans', base_unit: 'g' },
        { user: ids.other, organization: ids.otherOrg },
      );
      await assert.rejects(
        command('opening', {
          branch_id: ids.branch,
          item_id: foreign.id,
          quantity: '1',
          unit_cost_minor: '1',
          reason: 'Cross tenant',
        }),
        /NOT_FOUND/,
      );
      await assert.rejects(
        command('purchase.create', {
          branch_id: ids.otherBranch,
          vendor_id: vendor.id,
          items: [{ item_id: beans.id, quantity: '1', unit_cost_minor: '1' }],
        }),
        /FORBIDDEN/,
      );
      await assert.rejects(
        command(
          'waste',
          {
            branch_id: ids.branch2,
            item_id: beans.id,
            quantity: '1',
            reason: 'Wrong branch',
          },
          { user: ids.manager },
        ),
        /FORBIDDEN/,
      );
      await asUser(ids.other, async () => {
        assert.equal(
          (await db.query('select * from public.inventory_items')).rows.length,
          1,
        );
        assert.equal(
          (await db.query('select * from public.purchases')).rows.length,
          0,
        );
      });
    },
  );
  await t.test(
    'ledger quantity/value totals exactly reconcile with authoritative balances',
    async () => {
      const mismatch = await db.query(
        `select b.item_id from public.stock_balances b left join (select organization_id,branch_id,item_id,sum(quantity_change) q,sum(value_change_minor) v from public.stock_movements group by 1,2,3) m using(organization_id,branch_id,item_id) where b.quantity<>coalesce(m.q,0) or b.value_minor<>coalesce(m.v,0)`,
      );
      assert.equal(mismatch.rows.length, 0);
    },
  );
  await t.test(
    'expired module entitlement fails closed even for cached retries',
    async () => {
      const read = (view, branch = ids.branch, organization = org) =>
        db.query('select public.inventory_read($1,$2,$3) result', [
          organization,
          branch,
          view,
        ]);
      await asUser(ids.owner, async () => {
        const overview = (await read('overview')).rows[0].result;
        assert.equal(overview.item_count, 4);
        const context = (
          await db.query('select public.inventory_context() result')
        ).rows[0].result;
        assert.equal(context.length, 1);
        assert.equal(context[0].branches.length, 2);
        const list = (await read('items')).rows[0].result;
        assert.equal(list.page_size, 20);
        assert.equal(list.total, 4);
        const reconciliation = (await read('reconciliation')).rows[0].result;
        assert.equal(reconciliation.rows.length, 0);
        await assert.rejects(
          read('items', ids.otherBranch, ids.otherOrg),
          /FORBIDDEN/,
        );
      });
      await asUser(ids.manager, () =>
        assert.rejects(read('items', ids.branch2), /FORBIDDEN/),
      );
      await asUser(ids.cashier, () =>
        assert.rejects(read('overview'), /FORBIDDEN/),
      );
      await db.query(
        "update public.feature_entitlements set valid_until=now()-interval '1 second' where organization_id=$1 and feature='inventory'",
        [org],
      );
      await assert.rejects(item('Disabled'), /FORBIDDEN/);
      await asUser(ids.owner, async () =>
        assert.equal(
          (await db.query('select * from public.inventory_items')).rows.length,
          0,
        ),
      );
    },
  );
});
