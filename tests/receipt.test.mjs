import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const exports = {};
const orderDisplay = {};
new Function(
  'exports',
  ts.transpileModule(
    fs.readFileSync('src/features/orders/order-display.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText,
)(orderDisplay);

test('dashboard outstanding payment count accepts object, array and missing payment relationships', () => {
  const orders = [
    { status: 'completed', payments: { status: 'collected' } },
    { status: 'completed', payments: [{ status: 'verified' }] },
    { status: 'ready', payments: { status: 'unpaid' } },
    { status: 'new', payments: [] },
    { status: 'new', payments: null },
    { status: 'new' },
    { status: 'cancelled', payments: { status: 'unpaid' } },
    { status: 'payment_rejected', payments: [{ status: 'rejected' }] },
  ];
  assert.equal(orders.filter(orderDisplay.isOrderPaymentOutstanding).length, 4);
  assert.equal(orderDisplay.paymentStatus(orders[0]), 'collected');
  assert.equal(orderDisplay.paymentStatus(orders[1]), 'verified');
  assert.equal(orderDisplay.paymentStatus(orders[4]), undefined);
  assert.equal(orderDisplay.isPaymentCollected(orders[2]), false);
});
const display = {};
new Function(
  'exports',
  ts.transpileModule(fs.readFileSync('src/lib/number-format.ts', 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText,
)(display);
new Function(
  'exports',
  'require',
  ts.transpileModule(
    fs.readFileSync('src/features/counter/receipt.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText,
)(exports, (id) =>
  id === '@/lib/number-format'
    ? display
    : id === '@/data/site.json'
      ? { default: JSON.parse(fs.readFileSync('src/data/site.json', 'utf8')) }
      : (() => {
          throw new Error(id);
        })(),
);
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
  assert.match(html, /Paid amount:<\/span><span>0\.00 /);
  assert.ok(!html.includes('58mm auto'));
});
test('tracking and QR failures leave the paid sales receipt printable', async () => {
  const token = 'a'.repeat(64);
  for (const tracking of [
    { state: 'unavailable' },
    {
      state: 'ready',
      token,
      url: 'https://example.test/track-order/' + token,
    },
  ]) {
    const html = await exports.renderCounterReceipt(
      order,
      'logo',
      false,
      tracking,
      async () => {
        throw new Error('QR encoder unavailable');
      },
    );
    assert.match(html, /Invoice No\.: 123/);
    assert.match(html, /Paid amount:/);
    assert.doesNotMatch(html, /class="qr"|Track your order/);
  }
});
test('eligible receipt includes the stable tracking destination and preserves the printed order', () => {
  const token = 'a'.repeat(64);
  const url = 'https://example.test/cafe/track-order/' + token;
  assert.equal(exports.receiptTrackingUrl({ state: 'ready', url, token }), url);
  const html = exports.receiptHtml(
    { ...order, branches: { name: 'Test & Cafe' } },
    58,
    'logo',
    'data:image/png;base64,cXI=',
    'Cashier',
    { url, isArabic: true },
  );
  assert.ok(!html.includes(url));
  assert.ok(html.includes('تابع حالة طلبك'));
  assert.ok(html.includes('data:image/png;base64,cXI='));
  assert.ok(html.includes('Test &amp; Cafe'));
  assert.ok(html.includes('Invoice No.: 123'));
  assert.ok(html.includes('Visa:'));
});
test('an eligible receipt cannot silently substitute a homepage QR', () => {
  assert.equal(exports.receiptTrackingUrl({ state: 'not_applicable' }), null);
  assert.throws(
    () => exports.receiptTrackingUrl(),
    /TRACKING_RECEIPT_UNAVAILABLE/,
  );
  assert.throws(
    () => exports.receiptTrackingUrl({ state: 'unavailable' }),
    /TRACKING_RECEIPT_UNAVAILABLE/,
  );
  assert.throws(
    () =>
      exports.receiptTrackingUrl({
        state: 'ready',
        url: 'https://example.test/',
        token: 'a'.repeat(64),
      }),
    /TRACKING_RECEIPT_UNAVAILABLE/,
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
  assert.match(collected, /Paid amount:<\/span><span>350\.00 /);
  const cashierFallback = exports.receiptHtml(
    { ...order, paid_at: undefined, source: 'cashier' },
    80,
    'logo',
    'qr',
    'Cashier',
  );
  assert.match(cashierFallback, /Paid amount:<\/span><span>350\.00 /);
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
  assert.match(unpaid, /Paid amount:<\/span><span>0\.00 /);
});
