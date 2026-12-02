import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const exports = {};
new Function(
  'exports',
  ts.transpileModule(
    fs.readFileSync('src/features/counter/receipt.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText,
)(exports);
const order = {
  id: 'sample',
  number: 123,
  created_at: '2026-11-30T18:07:28Z',
  payment_method: 'card',
  total_minor: 35000,
  paid_at: '2026-11-30T18:07:28Z',
  order_items: [
    {
      product_name: '<script>alert(1)</script>',
      quantity: 2,
      unit_minor: 17500,
      line_minor: 35000,
    },
  ],
};
test('receipt uses saved totals, Cairo date, card method and escapes product HTML', () => {
  const html = exports.receiptHtml(order, 80, 'logo', 'qr', 'Cashier');
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('08:07:28 pm'));
  assert.ok(html.includes('Visa:'));
  assert.ok(html.includes('2 x 175'));
  assert.ok(html.includes('350'));
});
test('unpaid order is not presented as collected and narrow paper is supported', () => {
  const html = exports.receiptHtml(
    { ...order, paid_at: null },
    58,
    'logo',
    'qr',
    'Cashier',
  );
  assert.ok(html.includes('width:58mm'));
  assert.match(html, /Paid amount:<\/span><span>0 /);
  assert.ok(!html.includes('58mm auto'));
});
test('QR destination is the public website without order credentials', () => {
  assert.equal(
    exports.RECEIPT_SITE,
    'https://basmalaayman4.github.io/bareeq-coffee/',
  );
});
test('collected payment or cashier order shows full paid amount without paid_at column', () => {
  const collected = exports.receiptHtml(
    {
      ...order,
      paid_at: undefined,
      payments: { status: 'collected', amount_minor: 35000 },
    },
    80,
    'logo',
    'qr',
    'Cashier',
  );
  assert.match(collected, /Paid amount:<\/span><span>350 /);
  const cashierFallback = exports.receiptHtml(
    { ...order, paid_at: undefined, source: 'cashier' },
    80,
    'logo',
    'qr',
    'Cashier',
  );
  assert.match(cashierFallback, /Paid amount:<\/span><span>350 /);
  const unpaid = exports.receiptHtml(
    {
      ...order,
      paid_at: undefined,
      source: 'web',
      payments: { status: 'unpaid', amount_minor: 35000 },
    },
    80,
    'logo',
    'qr',
    'Cashier',
  );
  assert.match(unpaid, /Paid amount:<\/span><span>0 /);
});
