import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const exports = {};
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
    fs.readFileSync('src/features/inventory/format.ts', 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
)(exports, (id) => {
  assert.equal(id, '@/lib/number-format');
  return display;
});
const numeric = {};
const availability = {};
test('supplier editor stages multiple items, updates one row, and cancels unsaved changes', () => {
  const jsx = (type, props) => ({ type, props });
  const deps = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    './format': exports,
    './ui': {
      useInventoryLabels: () => ({
        label: (_, en) => en,
        isArabic: false,
        language: 'en',
      }),
    },
    './searchable-select': { SearchableSelect: 'picker' },
    '@/lib/numeric-input': numeric,
    '@/components/ui/select': { Select: 'select' },
    '@/components/ui/input': { TextInput: 'input' },
    '@/components/ui/button': { UIButton: 'button' },
    '@/components/ui/table': { DataTable: 'table' },
  };
  const supplier = {};
  new Function(
    'exports',
    'require',
    ts.transpileModule(
      fs.readFileSync('src/features/inventory/supplier-packages.tsx', 'utf8'),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
        },
      },
    ).outputText,
  )(supplier, (name) => deps[name] ?? {});
  const state = {
    rows: [],
    editor: null,
    setDraft(rows) {
      this.rows = rows;
    },
    setEditor(editor) {
      state.editor = editor;
    },
  };
  const nodes = (node) =>
    Array.isArray(node)
      ? node.flatMap(nodes)
      : node?.props
        ? [node, ...nodes(node.props.children)]
        : [];
  const render = () =>
    supplier.SupplierPackages({
      scope: { organization: { currency: 'EGP' } },
      state,
      active: true,
      busy: false,
    });
  const find = (type, predicate = () => true) =>
    nodes(render()).find((node) => node.type === type && predicate(node.props))
      .props;
  const click = (name) =>
    find('button', (props) => props.children === name).onClick();
  const change = (type, value, next) =>
    find(type, (props) => props.value === value).onChange({
      target: { value: next },
    });

  for (const [unit, expected] of [
    ['g', 'kg'],
    ['ml', 'l'],
    ['piece', 'piece'],
  ]) {
    render().props.actions.props.onClick();
    const item = {
      id: unit,
      name: unit,
      sku: unit,
      base_unit: unit,
      active: true,
    };
    find('picker').onSelect(item);
    assert.equal(state.editor.row.unit, expected);
    assert.equal(
      find('button', (props) => props.children === 'Add to List').disabled,
      true,
    );
    change('input', '', 'Bag');
    change('input', '', '300');
    click('Add to List');
    assert.equal(state.editor, null);
  }
  assert.equal(find('table').rows.length, 3);
  const action = (index, name) => {
    const table = find('table');
    nodes(
      table.columns
        .find((column) => column.key === 'actions')
        .cell(table.rows[index]),
    )
      .find((node) => node.type === 'button' && node.props.children === name)
      .props.onClick();
  };
  action(0, 'Edit');
  change('select', 'kg', 'g');
  assert.equal(state.editor.row.quantity, '');
  click('Cancel');
  assert.equal(state.rows[0].unit, 'kg');
  action(0, 'Edit');
  change('input', '300', '400');
  click('Update Item');
  assert.equal(state.rows[0].price, '400');
  assert.equal(state.rows.length, 3);
  action(2, 'Remove');
  assert.equal(state.rows.length, 2);
  render().props.actions.props.onClick();
  assert.ok(find('picker').excluded.has('g'));
  find('picker').onSelect(state.rows[0].item);
  assert.equal(state.editor.row, undefined);
  click('Cancel');
});
test('opening stock previews the selected unit and clears cost on unit changes', () => {
  const values = [];
  let cursor = 0;
  let language = 'en';
  const jsx = (type, props) => ({ type, props });
  const dependencies = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: {
      useState(initial) {
        const i = cursor++;
        if (!(i in values)) values[i] = initial;
        return [
          values[i],
          (value) => {
            values[i] = value;
          },
        ];
      },
    },
    '@/components/ui/input': { TextInput: 'input' },
    '@/components/ui/select': { Select: 'select' },
    '@/lib/numeric-input': numeric,
    './format': exports,
    './ui': {
      useInventoryLabels: () => ({
        language,
        isArabic: language === 'ar',
        label: (ar, en) => (language === 'ar' ? ar : en),
      }),
    },
  };
  const stock = {};
  new Function(
    'exports',
    'require',
    ts.transpileModule(
      fs.readFileSync(
        'src/features/inventory/opening-stock-fields.tsx',
        'utf8',
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
        },
      },
    ).outputText,
  )(stock, (name) => dependencies[name] ?? {});
  const render = (baseUnit) => {
    cursor = 0;
    return stock.OpeningStockFields({
      baseUnit,
      scope: { branchId: 'b', organization: { currency: 'EGP', branches: [] } },
    });
  };
  const nodes = (node) =>
    Array.isArray(node)
      ? node.flatMap(nodes)
      : node?.props
        ? [node, ...nodes(node.props.children)]
        : [node];
  for (const [baseUnit, unit, quantity, cost, balance, total] of [
    ['ml', 'l', '200', '50', '200 L', '10,000.00'],
    ['g', 'kg', '5', '300', '5 kg', '1,500.00'],
  ]) {
    language = 'en';
    values.length = 0;
    const field = (name) =>
      nodes(render(baseUnit)).find((node) => node?.props?.name === name).props;
    field('opening_cost').onChange({ target: { value: '100' } });
    field('opening_unit').onChange({ target: { value: unit } });
    assert.equal(field('opening_cost').value, '');
    assert.equal(
      field('opening_cost').suffix,
      `EGP / ${exports.unitLabel(unit, false)}`,
    );
    field('opening_quantity').onChange({ target: { value: quantity } });
    field('opening_cost').onChange({ target: { value: cost } });
    const rendered = nodes(render(baseUnit));
    assert.ok(
      rendered.some(
        (node) =>
          node?.props?.label ===
          `Cost per ${exports.unitLabel(unit, false, 'full')}`,
      ),
    );
    assert.equal(rendered.filter((node) => node === balance).length, 2);
    assert.ok(
      rendered.some((node) => typeof node === 'string' && node.includes(total)),
    );
    assert.ok(!rendered.includes('Base-unit cost'));
    language = 'ar';
    assert.ok(
      nodes(render(baseUnit)).some(
        (node) =>
          node?.props?.label ===
          `التكلفة لكل ${exports.unitLabel(unit, true, 'full')}`,
      ),
    );
  }
});
test('inventory quantities adopt readable units and localized unit names', () => {
  for (const [value, unit, expected] of [
    [200000, 'ml', '200 L'],
    [45000, 'g', '45 kg'],
    [1500, 'g', '1.5 kg'],
    [750, 'ml', '750 ml'],
    [250, 'g', '250 g'],
    [500, 'piece', '500 pieces'],
    ['1000.000001', 'g', '1.000000001 kg'],
  ])
    assert.equal(exports.formatInventoryQuantity(value, unit, 'en'), expected);
  assert.equal(exports.formatInventoryQuantity(200000, 'ml', 'ar'), '200 لتر');
  for (const [unit, en, ar] of [
    ['l', 'liter', 'لتر'],
    ['ml', 'milliliter', 'ملليلتر'],
    ['kg', 'kilogram', 'كيلوجرام'],
    ['g', 'gram', 'جرام'],
    ['piece', 'piece', 'قطعة'],
  ]) {
    assert.equal(exports.unitLabel(unit, false, 'full'), en);
    assert.equal(exports.unitLabel(unit, true, 'full'), ar);
  }
});
test('create and edit share one responsive opening stock form and hide it when ineligible', async () => {
  const values = [];
  const calls = [];
  let cursor = 0;
  const element = (type, props) => ({ type, props });
  const dependencies = {
    'react/jsx-runtime': { jsx: element, jsxs: element },
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in values)) values[index] = initial;
        return [
          values[index],
          (next) => {
            values[index] = next;
          },
        ];
      },
    },
    './hooks': {
      useInventoryCommand: (_, rpc) => ({
        execute: async (action, payload) => {
          calls.push({ rpc, action, payload });
          return true;
        },
      }),
    },
    './ui': {
      useInventoryLabels: () => ({
        label: (_, en) => en,
        language: 'en',
        isArabic: false,
      }),
    },
    './format': { ...exports, ...display },
    './opening-stock-fields': {
      OpeningStockFields: 'opening-fields',
      openingStockPayload: () => ({
        quantity: '5',
        unit_id: 'kg',
        unit_cost_minor: '30000',
      }),
    },
    '@/components/ui/checkbox': { Checkbox: 'checkbox' },
    '@/components/ui/input': { TextInput: 'input' },
    '@/components/ui/select': { Select: 'select' },
  };
  const forms = {};
  new Function(
    'exports',
    'require',
    ts.transpileModule(
      fs.readFileSync('src/features/inventory/entity-forms.tsx', 'utf8'),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
        },
      },
    ).outputText,
  )(forms, (name) => dependencies[name] ?? {});
  const render = (item) => {
    cursor = 0;
    return forms.ItemForm({
      scope: {
        branchId: 'branch',
        organization: { currency: 'EGP', branches: [] },
      },
      item,
      onDone: () => {},
    });
  };
  function find(node, type, name) {
    if (Array.isArray(node))
      return node.map((child) => find(child, type, name)).find(Boolean);
    if (!node) return undefined;
    return node.type === type && (!name || node.props.name === name)
      ? node
      : find(node.props?.children, type, name);
  }
  assert.equal(find(render(), 'checkbox').props.checked, false);
  find(render(), 'checkbox').props.onChange({ target: { checked: true } });
  assert.ok(find(render(), 'opening-fields'));
  const createLayout = render().props.children[0].props.className;
  assert.match(createLayout, /lg:grid-cols-2/);
  find(render(), 'checkbox').props.onChange({ target: { checked: false } });
  assert.equal(find(render(), 'opening-fields'), undefined);
  find(render(), 'input', 'minimum').props.onChange({
    target: { value: '2.5' },
  });
  find(render(), 'select', 'minimum_unit').props.onChange({
    target: { value: 'g' },
  });
  assert.equal(find(render(), 'input', 'minimum').props.value, '2500');
  find(render(), 'select', 'minimum_unit').props.onChange({
    target: { value: 'kg' },
  });
  assert.equal(find(render(), 'input', 'minimum').props.value, '2.5');
  const NativeFormData = globalThis.FormData;
  try {
    globalThis.FormData = class {
      get(key) {
        return { name: 'Beans', sku: 'BEANS', minimum: '0' }[key] ?? '';
      }
    };
    await render().props.onSubmit({ preventDefault() {}, currentTarget: {} });
    assert.equal(calls[0].action, 'item.save');
    assert.equal(calls[0].payload.minimum_quantity, '2500');
    assert.ok(!('opening' in calls[0].payload));

    values.length = 0;
    const item = {
      id: 'item',
      version: 1,
      active: true,
      base_unit: 'g',
      quantity: 0,
      minimum_quantity: '2500.000001',
      value_minor: 0,
      available_quantity: 0,
      has_inventory_history: false,
    };
    assert.equal(find(render(item), 'checkbox').props.checked, false);
    find(render(item), 'checkbox').props.onChange({
      target: { checked: true },
    });
    assert.ok(find(render(item), 'opening-fields'));
    assert.equal(render(item).props.children[0].props.className, createLayout);
    await render(item).props.onSubmit({
      preventDefault() {},
      currentTarget: {},
    });
    assert.equal(calls[1].action, 'item.edit_with_opening');
    assert.equal(calls[1].payload.id, 'item');
    assert.equal(calls[1].payload.minimum_quantity, '2500.000001');
    assert.equal(calls[1].payload.opening.quantity, '5');
    const withHistory = { ...item, has_inventory_history: true };
    assert.equal(find(render(withHistory), 'checkbox'), undefined);
    assert.equal(find(render(withHistory), 'opening-fields'), undefined);
    await render(withHistory).props.onSubmit({
      preventDefault() {},
      currentTarget: {},
    });
    assert.equal(calls[2].action, 'item.save');
    assert.ok(!('opening' in calls[2].payload));
  } finally {
    globalThis.FormData = NativeFormData;
  }
  assert.equal(calls.length, 3);
});
new Function(
  'exports',
  'require',
  ts.transpileModule(
    fs.readFileSync('src/features/counter/inventory-availability.ts', 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText,
)(availability, (id) => (id === '@/lib/number-format' ? display : {}));
test('counter shortage messages include localized ingredient names and exact quantities', () => {
  const shortage = {
    available: false,
    shortages: [
      {
        item_id: 'beans',
        name: 'Coffee beans',
        name_ar: 'حبوب القهوة',
        unit: 'g',
        required: '37.5',
        available: '18.5',
      },
    ],
  };
  const english = availability.inventoryMessage(shortage, 'en');
  assert.match(english, /Coffee beans: required 37.5 g, available 18.5 g/);
  const arabic = availability.inventoryMessage(shortage, 'ar');
  assert.match(arabic, /حبوب القهوة/);
  assert.match(arabic, /المطلوب/);
  assert.match(arabic, /المتاح/);
});
new Function(
  'exports',
  'require',
  ts.transpileModule(fs.readFileSync('src/lib/numeric-input.ts', 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText,
)(numeric, () => display);
test('shared numeric input rules distinguish pieces, fractional quantities, money, and zero', () => {
  const {
    numericAttributes,
    validateNumericValue: validate,
    numericValidationMessage: message,
  } = numeric;
  const piece = { kind: 'quantity', unit: 'piece' };
  const reorder = {
    kind: 'quantity',
    unit: 'kg',
    baseUnit: 'g',
    factor: 1000,
    inputPrecision: 9,
    allowZero: true,
  };
  assert.equal(validate('2.500000001', reorder), null);
  assert.equal(validate('2.5000000001', reorder), 'precision');
  assert.equal(validate('0', reorder), null);
  assert.deepEqual(numericAttributes(piece), {
    min: 1,
    step: 1,
    inputMode: 'numeric',
  });
  assert.equal(validate('100', piece), null);
  assert.equal(validate('100.5', piece), 'integer');
  assert.equal(validate('0', piece), 'positive');
  assert.equal(validate('0', { ...piece, allowZero: true }), null);
  assert.equal(validate('-1', piece), 'nonnegative');
  assert.equal(validate('-1', { ...piece, signed: true }), null);
  for (const [unit, qty] of [
    ['g', '18.5'],
    ['kg', '0.25'],
    ['ml', '0.000001'],
    ['l', '1.25'],
  ]) {
    const rule = { kind: 'quantity', unit };
    assert.equal(numericAttributes(rule).step, 'any');
    assert.equal(validate(qty, rule), null);
    assert.equal(validate('0.0000001', rule), 'precision');
  }
  const packageRule = {
    kind: 'quantity',
    baseUnit: 'piece',
    factor: '500.000000',
  };
  assert.equal(validate('0.5', packageRule), null);
  assert.equal(validate('0.001', packageRule), 'pieces');
  assert.equal(
    validate('0.000001', { kind: 'quantity', baseUnit: 'g', factor: '0.5' }),
    'conversionPrecision',
  );
  assert.equal(
    validate('0.25', { kind: 'quantity', baseUnit: 'g', factor: 1000 }),
    null,
  );
  const cost = {
    kind: 'money',
    currency: 'EGP',
    fractionalMinor: true,
    allowZero: true,
  };
  assert.equal(validate('0.0025', cost), null);
  assert.equal(validate('0.00000001', cost), null);
  assert.equal(
    validate('0.0025', { ...cost, fractionalMinor: false }),
    'precision',
  );
  assert.equal(validate('NaN', cost), 'number');
  assert.equal(validate('', cost, { required: true }), 'required');
  assert.equal(validate('101', piece, { max: 100 }), 'max');
  assert.equal(message('integer', piece, false), 'Enter a whole number.');
  assert.match(message('integer', piece, true), /عددًا صحيحًا/);
});
test('inventory input conversions preserve decimal precision and currency scale', () => {
  assert.equal(exports.toMinor('16.20', 'EGP'), '1620');
  assert.equal(exports.toMinor('0.000001', 'EGP'), '0.0001');
  assert.equal(exports.fromMinor('1620.000000', 'EGP'), '16.2');
  assert.equal(exports.toMinor('100', 'JPY'), '100');
  assert.equal(exports.toMinor('1.234', 'KWD'), '1234');
  assert.equal(exports.decimalDifference('0.3', '0.1'), '0.2');
  assert.equal(exports.decimalDifference('10.000001', '10'), '0.000001');
  assert.throws(() => exports.toMinor('1e20', 'EGP'), /INVALID_NUMBER/);
  assert.throws(() => exports.toMinor('NaN', 'EGP'), /INVALID_NUMBER/);
  assert.equal(exports.previewBaseQuantity('1.001', 1000, false), 1001);
  assert.equal(exports.previewBaseQuantity('0.58', 500, true), 290);
  assert.equal(exports.previewBaseQuantity('0.001', 500, true), null);
  assert.equal(exports.previewBaseQuantity('-1', 1000, false), null);
});
test('global display formatting is locale-aware, adaptive and presentation-only', () => {
  assert.equal(display.formatQuantity('1000.000000000000', 'en-US'), '1,000');
  assert.equal(display.formatQuantity('18.500000000000', 'en-US'), '18.5');
  assert.equal(display.formatQuantity('18.567000000000', 'en-US'), '18.6');
  assert.equal(display.formatQuantity('0.000001', 'en-US'), '0.000001');
  assert.equal(display.formatQuantity('-5000', 'en-US'), '-5,000');
  assert.equal(display.formatQuantity(null, 'en-US'), '—');
  assert.equal(display.formatQuantity('INVALID', 'en-US'), '—');
  assert.equal(display.formatQuantity('', 'en-US'), '—');
  assert.equal(display.formatQuantity(0, 'en-US'), '0');
  assert.equal(
    display.formatQuantity('12345678901.25', 'en-US'),
    '12,345,678,901.3',
  );
  assert.equal(display.formatQuantity('1000', 'ar-EG'), '1,000');
  assert.equal(display.formatQuantity('1000', 'ar'), '1,000');
  assert.match(display.formatCurrency('1500.5', 'EGP', 'en-US'), /1,500\.50/);
  assert.match(display.formatCurrency(300, 'EGP', 'ar-EG'), /300\.00/);
  assert.match(display.formatMoneyMinor(100, 'JPY', 'en-US'), /100/);
  assert.match(display.formatUnitCostMinor('85', 'EGP', 'en-US'), /0\.85/);
  assert.match(display.formatUnitCostMinor('4.5', 'EGP', 'en-US'), /0\.045/);
  assert.match(display.formatUnitCostMinor('0.25', 'EGP', 'en-US'), /0\.0025/);
  assert.match(
    display.formatUnitCostMinor('0.000001', 'EGP', 'en-US'),
    /0\.00000001/,
  );
  assert.equal(display.formatPercentage('75.583333333333', 'en-US'), '75.6%');
  assert.equal(display.formatPercentage(20, 'en-US'), '20%');
});
test('purchase preview validates full-line discount and tax without altering raw inputs', () => {
  const args = ['2', '100', '10', '5', '1000.000000000000', 'g', 'EGP'];
  const p = exports.purchaseLinePreview(...args);
  assert.equal(p.baseQuantity, 2000);
  assert.equal(p.subtotalMinor, 20000);
  assert.equal(p.totalMinor, 19500);
  assert.equal(
    exports.purchaseLinePreview(
      '1',
      '20',
      '',
      '',
      '500.000000000000',
      'piece',
      'EGP',
    ).baseQuantity,
    500,
  );
  assert.equal(
    exports.purchaseLinePreview('1', '10', '11', '', '1', 'g', 'EGP'),
    null,
  );
  assert.equal(
    exports.purchaseLinePreview('0', '10', '', '', '1', 'g', 'EGP'),
    null,
  );
  assert.equal(
    exports.purchaseLinePreview('1', '-10', '', '', '1', 'g', 'EGP'),
    null,
  );
  assert.equal(
    exports.purchaseLinePreview('0.001', '10', '', '', '500', 'piece', 'EGP'),
    null,
  );
  assert.equal(
    exports.purchaseLinePreview('1', '0.045', '', '', '1000', 'ml', 'EGP')
      .totalMinor,
    4.5,
  );
});
