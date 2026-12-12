import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

function load(file, dependencies) {
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', code)(
    (name) => dependencies[name],
    exports,
  );
  return exports;
}
const validation = load('src/features/checkout/validation.ts', {});

test('POS cards show accepted cart quantities and disable unavailable additions', () => {
  const jsx = (type, props) => ({ type, props });
  const { CounterMenu } = load(
    'src/features/counter/components/counter-menu.tsx',
    {
      'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
      react: { useMemo: (read) => read(), useState: (value) => [value] },
      '@/i18n/i18n-provider': {
        useI18n: () => ({ language: 'en', t: (key) => key }),
      },
      '@/i18n/use-money': { useMoney: () => String },
      '@/i18n/catalog-label': { catalogLabel: (product) => product.name },
      '@/lib/number-format': { formatQuantity: String },
      '@/components/ui/button': { UIButton: 'action' },
      '@/components/ui/search-input': { SearchInput: 'search' },
      '@/components/ui/status-badge': { StatusBadge: 'badge' },
      '@/components/ui/select': { Select: 'select' },
      '../inventory-availability': {
        inventoryMessage: () => 'Recipe incomplete.',
      },
      './counter-quantity-stepper': { CounterQuantityStepper: 'stepper' },
      'lucide-react': {},
    },
  );
  const product = {
    id: 'espresso',
    name: 'Espresso',
    price_minor: 5000,
    variants: [],
    modifiers: [],
  };
  let available = true;
  let opened = 0;
  const changes = [];
  const nodes = (node) =>
    Array.isArray(node)
      ? node.flatMap(nodes)
      : node?.props
        ? [node, ...nodes(node.props.children)]
        : [];
  const render = (lines = [], validatingQuantity = false) =>
    nodes(
      CounterMenu({
        lines,
        validatingQuantity,
        products: [product],
        menu: {},
        authorizedBranches: [],
        inventory: {},
        productAvailability: () => ({ available, shortages: [] }),
        openProduct: () => opened++,
        setQuantity: (...args) => changes.push(args),
      }),
    );
  const add = (tree) =>
    tree.find(
      (node) => node.type === 'action' && node.props.children.includes('Add'),
    );
  const stepper = (tree) => tree.find((node) => node.type === 'stepper')?.props;
  add(render()).props.onClick();
  assert.equal(opened, 1);
  assert.equal(stepper(render()), undefined);
  assert.equal(add(render([], true)).props.disabled, true);
  const lines = [{ key: 'espresso:', product, quantity: 2 }];
  assert.equal(stepper(render(lines)).quantity, 2);
  assert.equal(add(render(lines)), undefined);
  stepper(render(lines)).onChange(1);
  assert.deepEqual(changes, [['espresso:', 1]]);
  assert.ok(add(render()));
  available = false;
  assert.equal(add(render()), undefined);
  assert.equal(
    render().find((node) => node.type === 'button').props.disabled,
    true,
  );
  assert.equal(stepper(render(lines)).canIncrease, false);
});
function fixture(createFails = false) {
  const values = [];
  let cursor = 0;
  let paymentEffect;
  let cleared = 0;
  const calls = [];
  const requests = [];
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  };
  let shouldFail = createFails;
  const order = (method) => ({
    id: 'order-id',
    number: 123,
    status: 'new',
    payment_method: method,
    payment_collection_mode: 'on_delivery',
  });
  globalThis.fetch = async () => {
    assert.fail('Checkout must not upload a payment receipt');
  };
  const hook = load('src/features/checkout/hooks/use-checkout.ts', {
    react: {
      useState: (initial) => {
        const index = cursor++;
        if (!(index in values)) values[index] = initial;
        return [
          values[index],
          (next) => {
            values[index] = next;
          },
        ];
      },
      useRef: (initial) => {
        const index = cursor++;
        return (values[index] ??= { current: initial });
      },
      useEffect: (effect, dependencies) => {
        if (dependencies?.length === 5) paymentEffect = effect;
      },
    },
    '@/features/cart/hooks/use-cart': {
      useCart: () => ({
        cart: [
          { id: 'coffee', variant_id: null, modifier_ids: [], quantity: 1 },
        ],
        clear: () => {
          cleared++;
        },
        quantity: () => {},
      }),
    },
    '@/features/catalog/hooks/use-menu': {
      useProducts: () => [
        {
          id: 'coffee',
          available: true,
          price: 10,
          price_minor: 1000,
          variants: [],
          modifiers: [],
        },
      ],
      useMenu: () => ({
        data: { branches: [{ id: 'branch', instapay_details: '01018652532' }] },
      }),
    },
    '@/features/checkout/model': {
      PENDING: 'pending',
      secret: () => 'test-capability',
    },
    '@/lib/supabase': {
      config: { url: 'https://example.invalid', key: 'public' },
    },
    '@/services/api': {
      api: async (action, body) => {
        if (action === 'checkout_methods')
          return {
            cash: true,
            instapay: true,
            zones: [
              {
                id: 'helwan',
                governorate_id: 'cairo',
                fee_minor: 2500,
                minimum_minor: 0,
              },
            ],
          };
        calls.push(action);
        requests.push({ action, body });
        if (action === 'quote') return { quote_hash: 'test-quote' };
        if (shouldFail) throw new Error('Connection interrupted');
        return order(body.order.payment_method);
      },
    },
    '../validation': validation,
  });
  const render = () => {
    cursor = 0;
    return hook.useCheckout({ checkout: true });
  };
  const controller = render();
  controller.setName('Test Customer');
  controller.setPhone('01018652532');
  controller.setMethod('instapay');
  controller.setQuote({ quote_hash: 'test-quote' });
  return {
    render,
    calls,
    requests,
    storage,
    cleared: () => cleared,
    async loadPaymentMethods() {
      render();
      paymentEffect();
      await Promise.resolve();
    },
    recover: () => {
      shouldFail = false;
    },
  };
}
test('InstaPay creates an unpaid collection order without a receipt upload', async () => {
  const f = fixture();
  await f.render().place();
  assert.deepEqual(f.calls, ['create']);
  assert.equal(f.requests[0].body.order.payment_method, 'instapay');
  assert.equal(f.render().order.status, 'new');
  assert.equal(f.render().order.payment_collection_mode, 'on_delivery');
  assert.equal(f.render().confirmationOpen, true);
  assert.equal(f.cleared(), 1);
  f.render().dismissConfirmation();
  assert.equal(f.storage.size, 0);
});
test('Cash uses the same confirmation flow', async () => {
  const f = fixture();
  f.render().setMethod('cash');
  await f.render().place();
  assert.deepEqual(f.calls, ['create']);
  assert.equal(f.render().order.payment_method, 'cash');
  assert.equal(f.render().confirmationOpen, true);
});
test('failed creation retries the saved order with the original key', async () => {
  const f = fixture(true);
  await f.render().place();
  const saved = JSON.parse(f.storage.get('pending'));
  assert.match(f.render().error, /Connection interrupted/);
  f.recover();
  await f.render().submit(saved);
  assert.deepEqual(f.calls, ['create', 'create']);
  assert.deepEqual(f.requests[0].body, f.requests[1].body);
  assert.equal(f.render().confirmationOpen, true);
});
test('frontend accepts Arabic digits and rejects an invalid Egyptian prefix', () => {
  assert.equal(validation.customerError('عميل تجريبي', '٠١٠١٨٦٥٢٥٣٢'), '');
  assert.match(
    validation.customerError('Customer', '01312345678'),
    /Egyptian mobile/,
  );
});
test('invalid details produce field errors without sending an order or a page-wide error', async () => {
  const f = fixture();
  f.render().setName(' ');
  f.render().setPhone('123');
  f.render().setFulfillment('delivery');
  assert.deepEqual(f.render().fieldErrors, {});
  await f.render().place();
  assert.deepEqual(f.render().fieldErrors, {
    name: true,
    phone: true,
    address: true,
  });
  assert.equal(f.render().error, '');
  assert.deepEqual(f.calls, []);
  f.render().setPhone('01018652532');
  assert.equal(f.render().fieldErrors.phone, undefined);
});
test('delivery uses the configured zone fee and collection clears the fee and address', async () => {
  const f = fixture();
  assert.equal(f.render().estimatedTotal, 1000);
  f.render().setFulfillment('delivery');
  await f.loadPaymentMethods();
  f.render().selectDeliveryZone('helwan');
  f.render().setAddress('  10 Test Street  ');
  f.render().setNotes('Leave at reception');
  assert.equal(f.render().deliveryMinor, 2500);
  assert.equal(f.render().estimatedTotal, 3500);
  assert.equal(f.render().payload().address, '10 Test Street');
  assert.equal(f.render().payload().notes, 'Leave at reception');
  assert.equal(f.render().payload().delivery_zone_id, 'helwan');
  assert.equal(f.render().payload().delivery_minor, undefined);
  f.render().setFulfillment('takeaway');
  assert.equal(f.render().estimatedTotal, 1000);
  assert.equal(f.render().payload().address, undefined);
});
test('delivery address stays in the saved order for safe retries', async () => {
  const f = fixture();
  f.render().setFulfillment('delivery');
  await f.loadPaymentMethods();
  f.render().selectDeliveryZone('helwan');
  f.render().setAddress('10 Test Street, apartment 2');
  f.render().setQuote({ quote_hash: 'test-quote' });
  await f.render().place();
  assert.equal(
    JSON.parse(f.storage.get('pending')).order.address,
    '10 Test Street, apartment 2',
  );
  assert.equal(f.requests[0].body.order.address, '10 Test Street, apartment 2');
});
test('confirmOrder quotes and places an order in a single action when no quote exists yet', async () => {
  const f = fixture();
  f.render().setQuote(null);
  await f.render().confirmOrder();
  assert.deepEqual(f.calls, ['quote', 'create']);
  assert.equal(f.render().confirmationOpen, true);
});

test('checkout shows contextual collection instructions and a text-only submit button', () => {
  const jsx = (type, props) => ({ type, props });
  const { CheckoutForm } = load(
    'src/features/checkout/components/checkout-form.tsx',
    {
      'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
      'lucide-react': {},
      '@/components/ui/select': { Select: 'select' },
      '@/data/site.json': { default: { currency: 'EGP' } },
      '@/i18n/i18n-provider': { useI18n: () => ({ isArabic: false }) },
      '@/lib/number-format': { formatCurrency: () => '10.00 EGP' },
      '../validation': validation,
    },
  );
  const nodes = (node) =>
    Array.isArray(node)
      ? node.flatMap(nodes)
      : node?.props
        ? [node, ...nodes(node.props.children)]
        : [];
  const content = (node) =>
    Array.isArray(node)
      ? node.map(content).join(' ')
      : typeof node === 'string'
        ? node
        : node?.props
          ? content(node.props.children)
          : '';
  const render = (method, fulfillment) =>
    CheckoutForm({
      method,
      fulfillment,
      menu: {},
      fieldErrors: {},
      canOrder: true,
      paymentMethods: { cash: true, instapay: true },
    });
  const pickup = render('instapay', 'takeaway');
  assert.match(content(pickup), /show the confirmation to the cashier/);
  assert.match(content(render('instapay', 'delivery')), /your delivery rider/);
  assert.doesNotMatch(
    content(render('cash', 'delivery')),
    /transfer the total/,
  );
  const buttons = nodes(pickup).filter((node) => node.type === 'button');
  const pay = buttons.find((node) =>
    content(node).includes('InstaPay on collection'),
  );
  assert.equal(pay.props.disabled, false);
  const submit = buttons.find((node) => node.props.type === 'submit');
  assert.equal(content(submit), 'Confirm order 10.00 EGP');
  assert.equal(nodes(submit).length, 3);
  assert.ok(!nodes(pickup).some((node) => node.props.type === 'file'));
  assert.doesNotMatch(
    content(pickup),
    /Freshly prepared|Secure checkout|Fast support/,
  );
});
