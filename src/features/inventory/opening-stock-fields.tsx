import { useState } from 'react';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { TextArea } from '@/components/ui/textarea';
import { SectionCard } from '@/components/ui/section-card';
import { validateNumericValue } from '@/lib/numeric-input';
import {
  compatibleCountUnits,
  displayMoney,
  formatInventoryQuantity,
  previewBaseQuantity,
  toMinor,
  unitLabel,
  unitScale,
} from './format';
import { useInventoryLabels } from './ui';
import type { InventoryScope } from './types';

export function openingStockPayload(data: FormData, currency: string) {
  return {
    quantity: String(data.get('opening_quantity') ?? ''),
    unit_id: String(data.get('opening_unit') ?? ''),
    unit_cost_minor: toMinor(String(data.get('opening_cost') ?? ''), currency),
    notes: String(data.get('opening_notes') ?? ''),
  };
}

export function OpeningStockFields({
  scope,
  baseUnit,
}: {
  scope: InventoryScope;
  baseUnit: string;
}) {
  const { label, language, isArabic } = useInventoryLabels();
  const { currency, branches } = scope.organization;
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState(baseUnit);
  const [cost, setCost] = useState('');
  const factor = 10 ** unitScale(unit);
  const quantityRule = { kind: 'quantity', unit, baseUnit, factor } as const;
  const costRule = {
    kind: 'money',
    currency,
    allowZero: true,
    fractionalMinor: true,
  } as const;
  const baseQuantity = validateNumericValue(quantity, quantityRule, {
    required: true,
  })
    ? null
    : previewBaseQuantity(quantity, factor, baseUnit === 'piece');
  const costMinor = validateNumericValue(cost, costRule, { required: true })
    ? null
    : Number(toMinor(cost, currency));
  const baseCost = costMinor === null ? null : costMinor / factor;
  const quantityText = (value: number | null) =>
    value === null ? '—' : formatInventoryQuantity(value, baseUnit, language);
  const total =
    baseQuantity === null || baseCost === null
      ? '—'
      : displayMoney(baseQuantity * baseCost, currency, language);
  return (
    <SectionCard
      title={label('الرصيد الافتتاحي', 'Opening Stock')}
      icon="scale"
      bodyClassName="grid gap-4"
    >
      <div className="text-sm">
        <strong>{label('الفرع', 'Branch')}</strong>
        <p>{branches.find((branch) => branch.id === scope.branchId)?.name}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={label('الكمية الأولية', 'Initial quantity')} required>
          <TextInput
            type="number"
            name="opening_quantity"
            numeric={quantityRule}
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </Field>
        <Field label={label('الوحدة', 'Measurement unit')} required>
          <Select
            name="opening_unit"
            value={unit}
            onChange={(e) => {
              setUnit(e.target.value);
              setCost('');
            }}
            required
          >
            {compatibleCountUnits(baseUnit).map((option) => (
              <option key={option} value={option}>
                {unitLabel(option, isArabic)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field
        label={label(
          `التكلفة لكل ${unitLabel(unit, true, 'full')}`,
          `Cost per ${unitLabel(unit, false, 'full')}`,
        )}
        required
      >
        <TextInput
          type="number"
          name="opening_cost"
          numeric={costRule}
          required
          value={cost}
          onChange={(e) => setCost(e.target.value)}
          suffix={`${currency} / ${unitLabel(unit, isArabic)}`}
        />
      </Field>
      <Field label={label('ملاحظات (اختياري)', 'Notes (optional)')}>
        <TextArea name="opening_notes" maxLength={350} />
      </Field>
      <div className="grid gap-2 rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-3.5 text-sm">
        {[
          [label('إجمالي قيمة المخزون', 'Total inventory value'), total],
          [
            label('الرصيد بعد الحركة', 'Balance after movement'),
            quantityText(baseQuantity),
          ],
          [
            label(
              'الكمية المتاحة بعد الحركة',
              'Available quantity after movement',
            ),
            quantityText(baseQuantity),
          ],
        ].map(([name, value]) => (
          <div key={name} className="flex justify-between gap-2">
            <span>{name}</span>
            <strong>
              <bdi>{value}</bdi>
            </strong>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}
