import { useState, type FormEvent } from 'react';
import { validateNumericValue, type NumericRule } from '@/lib/numeric-input';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { TextArea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { StatusBadge } from '@/components/ui/status-badge';
import { useInventoryCommand } from './hooks';
import {
  currencyDigits,
  displayMoney,
  toMinor,
  previewBaseQuantity,
  formatQuantity,
  formatUnitCostMinor,
} from './format';
import { FormActions, InventoryError, useInventoryLabels } from './ui';
import type { InventoryItem, InventoryScope } from './types';

const reasons = [
  ['expired', 'منتهي الصلاحية', 'Expired'],
  ['prep_damage', 'تلف أثناء التحضير', 'Preparation damage'],
  ['storage_damage', 'تلف التخزين', 'Storage damage'],
  ['order_error', 'خطأ في الطلب', 'Order error'],
  ['spillage', 'انسكاب أو كسر', 'Spillage / breakage'],
  ['other', 'أخرى', 'Other'],
];

export function stockReasonLabel(
  reason: string,
  label: (ar: string, en: string) => string,
) {
  const [code, ...notes] = reason.split(' — ');
  const match = reasons.find((row) => row[0] === code);
  if (code === 'Opening stock')
    return (
      label('الرصيد الافتتاحي', 'Opening stock') + reason.slice(code.length)
    );
  if (match) return [label(match[1], match[2]), ...notes].join(' — ');
  if (reason.startsWith('Manual adjustment: '))
    return `${label('تسوية يدوية', 'Manual adjustment')}: ${reason.slice('Manual adjustment: '.length)}`;
  return reason;
}

export function StockEntryForm({
  scope,
  item,
  kind,
  onDone,
  onCancel,
}: {
  scope: InventoryScope;
  item: InventoryItem;
  kind: 'opening' | 'waste' | 'adjustment';
  onDone: () => void;
  onCancel?: () => void;
}) {
  const { label, language, isArabic } = useInventoryLabels();
  const command = useInventoryCommand(scope, 'stock_entry');
  const [error, setError] = useState<unknown>(null);
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState(item.base_unit);
  const [pack, setPack] = useState('');
  const [cost, setCost] = useState('');
  const [reason, setReason] = useState(kind === 'waste' ? 'expired' : '');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const options =
    item.base_unit === 'g'
      ? ['g', 'kg']
      : item.base_unit === 'ml'
        ? ['ml', 'l']
        : ['piece', 'carton'];
  const factor =
    unit === 'carton' ? Number(pack) : ['kg', 'l'].includes(unit) ? 1000 : 1;
  const baseQty =
    previewBaseQuantity(quantity, factor, item.base_unit === 'piece') ?? NaN;
  const current = Number(item.quantity),
    available = Number(item.available_quantity);
  const delta =
    kind === 'adjustment'
      ? baseQty - current
      : kind === 'waste'
        ? -baseQty
        : baseQty;
  const needsCost =
    kind === 'opening' || (kind === 'adjustment' && delta > 0 && current === 0);
  const currency = scope.organization.currency;
  const quantityRule: NumericRule = {
    kind: 'quantity',
    unit,
    baseUnit: item.base_unit,
    factor,
    allowZero: kind === 'adjustment',
  };
  const costRule: NumericRule = {
    kind: 'money',
    currency,
    allowZero: true,
    fractionalMinor: true,
  };
  const enteredCost = Number(cost) * 10 ** currencyDigits(currency);
  const average = current > 0 ? Number(item.value_minor) / current : 0;
  const value = delta * (needsCost ? enteredCost / factor : average);
  const valid =
    quantity !== '' &&
    !validateNumericValue(quantity, quantityRule, { required: true }) &&
    Number.isFinite(baseQty) &&
    factor > 0 &&
    factor <= 1000000 &&
    (unit !== 'carton' || Number.isInteger(factor)) &&
    baseQty >= 0 &&
    delta !== 0 &&
    available + delta >= -1e-9 &&
    (item.base_unit !== 'piece' || Number.isInteger(baseQty)) &&
    (kind === 'adjustment' || baseQty > 0) &&
    (!needsCost ||
      (!validateNumericValue(cost, costRule, { required: true }) &&
        Number.isFinite(enteredCost))) &&
    !!reason.trim();
  const qtyText = (v: number) =>
    Number.isFinite(v)
      ? `${formatQuantity(v, language)} ${item.base_unit}`
      : '—';
  const moneyText = (v: number) =>
    Number.isFinite(v) ? displayMoney(v, currency, language) : '—';
  const unitMoneyText = (v: number) =>
    Number.isFinite(v) ? formatUnitCostMinor(v, currency, language) : '—';
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!valid || !confirmed) return;
    setError(null);
    try {
      if (
        await command.execute(kind, {
          branch_id: scope.branchId,
          item_id: item.id,
          quantity,
          unit_id: unit === 'carton' ? 'piece' : unit,
          pack_size: unit === 'carton' ? pack : '1',
          reason,
          notes,
          confirmed,
          ...(kind === 'adjustment'
            ? {
                expected_quantity: item.quantity,
                expected_value_minor: item.value_minor,
              }
            : {}),
          ...(needsCost ? { unit_cost_minor: toMinor(cost, currency) } : {}),
        })
      )
        onDone();
    } catch (e) {
      setError(e);
    }
  }
  return (
    <form className="grid gap-4" onSubmit={submit}>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-3.5">
        <div>
          <strong className="block text-sm">
            {isArabic && item.name_ar ? item.name_ar : item.name}
          </strong>
          <span className="text-xs text-[#7A6E68]">{item.sku}</span>
        </div>
        <StatusBadge tone="brand">
          {label('المتاح', 'Available')}: {qtyText(available)}
        </StatusBadge>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={
            kind === 'adjustment'
              ? label('الكمية الفعلية', 'Actual counted quantity')
              : label('الكمية', 'Quantity')
          }
          required
        >
          <TextInput
            type="number"
            numeric={quantityRule}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            required
          />
        </Field>
        <Field label={label('الوحدة', 'Unit')} required>
          <Select value={unit} onChange={(e) => setUnit(e.target.value)}>
            {options.map((u) => (
              <option key={u} value={u}>
                {u === 'carton' ? label('كرتونة', 'Carton') : u}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {unit === 'carton' && (
        <Field
          label={label('عدد القطع في الكرتونة', 'Pieces per carton')}
          required
        >
          <TextInput
            type="number"
            numeric={{ kind: 'integer' }}
            max="1000000"
            required
            value={pack}
            onChange={(e) => setPack(e.target.value)}
          />
        </Field>
      )}
      {needsCost && (
        <Field
          label={label('التكلفة لكل وحدة مختارة', 'Cost per selected unit')}
          required
        >
          <TextInput
            type="number"
            numeric={costRule}
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            suffix={`${currency} / ${unit}`}
            required
          />
        </Field>
      )}
      <div className="grid gap-2 rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-3.5 text-sm">
        {[
          [label('الرصيد النظري', 'Theoretical stock'), qtyText(current)],
          [
            label('الكمية بالوحدة الأساسية', 'Base-unit quantity'),
            quantity === '' ? '—' : qtyText(baseQty),
          ],
          [
            label('فرق الكمية', 'Quantity change'),
            quantity === '' ? '—' : qtyText(delta),
          ],
          [
            label('تكلفة الوحدة الأساسية', 'Base-unit cost'),
            unitMoneyText(needsCost ? enteredCost / factor : average),
          ],
          [
            kind === 'adjustment'
              ? label('قيمة الفرق', 'Variance value')
              : kind === 'opening'
                ? label('إجمالي قيمة المخزون', 'Total inventory value')
                : label('تكلفة الهالك المقدرة', 'Estimated wastage cost'),
            quantity === ''
              ? '—'
              : moneyText(kind === 'waste' ? -value : value),
          ],
          [
            label('الرصيد بعد الحركة', 'Resulting stock'),
            quantity === '' ? '—' : qtyText(current + delta),
          ],
          [
            label('المتاح بعد الحركة', 'Remaining available'),
            quantity === '' ? '—' : qtyText(available + delta),
          ],
        ].map(([name, val]) => (
          <div key={name} className="flex justify-between gap-2">
            <span>{name}</span>
            <strong>
              <bdi>{val}</bdi>
            </strong>
          </div>
        ))}
      </div>
      {quantity !== '' && available + delta < -1e-9 && (
        <p className="text-sm text-[#B42318]">
          {label(
            'الكمية تتجاوز الرصيد المتاح.',
            'Quantity exceeds available stock.',
          )}
        </p>
      )}
      <Field label={label('السبب', 'Reason')} required>
        {kind === 'waste' ? (
          <Select value={reason} onChange={(e) => setReason(e.target.value)}>
            {reasons.map(([id, ar, en]) => (
              <option key={id} value={id}>
                {label(ar, en)}
              </option>
            ))}
          </Select>
        ) : (
          <TextInput
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={120}
            required
          />
        )}
      </Field>
      <Field label={label('ملاحظات (اختياري)', 'Notes (optional)')}>
        <TextArea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={350}
        />
      </Field>
      <Checkbox
        required
        checked={confirmed}
        onChange={(e) => setConfirmed(e.target.checked)}
        label={label(
          'أؤكد الكمية والسبب وتحديث سجل المخزون.',
          'I confirm the quantity, reason and inventory ledger update.',
        )}
      />
      <InventoryError error={error || command.error} />
      <FormActions
        busy={command.isPending}
        disabled={!valid || !confirmed}
        onCancel={onCancel}
      />
    </form>
  );
}
