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
