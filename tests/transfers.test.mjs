import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { inventoryDatabase, ids } from './helpers/inventory-database.mjs';

test('branch transfers preserve quantity, valuation and authorization', async (t) => {
  const { db, org, asUser, command } = await inventoryDatabase();
  t.after(() => db.close());
  await db.exec(
    fs.readFileSync(
      'supabase/migrations/20261210172329_stock_transfers.sql',
      'utf8',
    ),
  );
  const beans = await command('item.save', {
    name: 'Beans',
    sku: 'TRANSFER-BEANS',
    base_unit: 'g',
  });
  const cups = await command('item.save', {
    name: 'Cups',
    sku: 'TRANSFER-CUPS',
    base_unit: 'piece',
  });
  await command('opening', {
    branch_id: ids.branch,
    item_id: beans.id,
    quantity: '1000',
    unit_cost_minor: '3',
    reason: 'Opening stock',
  });
  await command('opening', {
    branch_id: ids.branch2,
    item_id: beans.id,
    quantity: '100',
    unit_cost_minor: '5',
    reason: 'Opening stock',
  });
  const run = (action, p, key = crypto.randomUUID(), user = ids.owner) =>
    asUser(
      user,
      async () =>
        (
          await db.query('select public.transfer_command($1,$2,$3,$4) value', [
            org,
            action,
            key,
            p,
          ])
        ).rows[0].value,
    );
  const balance = async (branch) =>
    (
      await db.query(
        'select quantity,value_minor from public.stock_balances where item_id=$1 and branch_id=$2',
        [beans.id, branch],
      )
    ).rows[0];
  const payload = {
    source_branch_id: ids.branch,
    destination_branch_id: ids.branch2,
    notes: 'Replenish second branch',
    items: [{ item_id: beans.id, quantity: '250' }],
  };
  let transfer;
  await t.test(
    'draft has no stock effect and validates same/cross-tenant branches and units',
    async () => {
      transfer = await run('create', payload);
      assert.equal(Number((await balance(ids.branch)).quantity), 1000);
      await assert.rejects(
        run('create', { ...payload, destination_branch_id: ids.branch }),
      );
      await assert.rejects(
        run('create', { ...payload, destination_branch_id: ids.otherBranch }),
        /INVALID_DESTINATION/,
      );
      await assert.rejects(
        run('create', {
          ...payload,
          items: [{ item_id: cups.id, quantity: '0.5' }],
        }),
      );
      await assert.rejects(
        run('create', {
          ...payload,
          items: [{ item_id: beans.id, quantity: '0' }],
        }),
      );
    },
  );
  await t.test(
    'dispatch is idempotent, reduces source only, locks cost in transit',
    async () => {
      const key = crypto.randomUUID();
      await run('dispatch', { id: transfer.id }, key);
      await run('dispatch', { id: transfer.id }, key);
      assert.equal(Number((await balance(ids.branch)).quantity), 750);
      assert.equal(Number((await balance(ids.branch2)).quantity), 100);
      assert.equal(
        Number(
          (
            await db.query(
              'select value_minor from public.stock_transfer_items where transfer_id=$1',
              [transfer.id],
            )
          ).rows[0].value_minor,
        ),
        750,
      );
      await assert.rejects(
        run('cancel', { id: transfer.id }),
        /INVALID_TRANSITION/,
      );
      await assert.rejects(
        run('dispatch', { id: transfer.id }),
        /INVALID_TRANSITION/,
      );
    },
  );
  await t.test(
    'only receiving-branch permission can receive; immutable costs survive source changes',
    async () => {
      await assert.rejects(
        run('receive', { id: transfer.id }, crypto.randomUUID(), ids.manager),
        /FORBIDDEN/,
      );
      await command('adjustment', {
        branch_id: ids.branch,
        item_id: beans.id,
        quantity: '100',
        unit_cost_minor: '9',
        reason: 'New inventory',
      });
      const key = crypto.randomUUID();
      await run('receive', { id: transfer.id }, key);
      await run('receive', { id: transfer.id }, key);
      const b = await balance(ids.branch2);
      assert.equal(Number(b.quantity), 350);
      assert.equal(Number(b.value_minor), 1250);
      await assert.rejects(
        run('receive', { id: transfer.id }),
        /INVALID_TRANSITION/,
      );
      const m = (
        await db.query(
          'select sum(quantity_change) quantity,sum(value_change_minor) value from public.stock_movements where reference_id=$1',
          [transfer.id],
        )
      ).rows[0];
      assert.equal(Number(m.quantity), 0);
      assert.equal(Number(m.value), 0);
    },
  );
  await t.test(
    'a shortage rolls back every line and document status',
    async () => {
      const x = await run('create', {
        ...payload,
        items: [
          { item_id: beans.id, quantity: '10' },
          { item_id: cups.id, quantity: '1' },
        ],
      });
      const before = await balance(ids.branch);
      await assert.rejects(run('dispatch', { id: x.id }), /INSUFFICIENT_STOCK/);
      assert.deepEqual(await balance(ids.branch), before);
      assert.equal(
        (
          await db.query(
            'select status from public.stock_transfers where id=$1',
            [x.id],
          )
        ).rows[0].status,
        'draft',
      );
    },
  );
  await t.test(
    'anonymous and cashier operations fail; direct ledger/document writes remain blocked',
    async () => {
      await assert.rejects(
        run('create', payload, crypto.randomUUID(), ids.cashier),
        /FORBIDDEN/,
      );
      await assert.rejects(
        asUser(ids.owner, () =>
          db.exec("update public.stock_transfers set status='received'"),
        ),
        /permission denied/,
      );
      const rows = await asUser(ids.other, () =>
        db.query('select * from public.stock_transfers'),
      );
      assert.equal(rows.rows.length, 0);
      await assert.rejects(
        asUser(ids.manager, () =>
          db.query('select public.transfer_read($1,$2)', [org, ids.branch2]),
        ),
        /FORBIDDEN/,
      );
    },
  );
});
