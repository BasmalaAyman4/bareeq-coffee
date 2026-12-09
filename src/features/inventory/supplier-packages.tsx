import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { UIButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { DataTable } from '@/components/ui/table';
import { validateNumericValue } from '@/lib/numeric-input';
import { SearchableSelect } from './searchable-select';
import { SectionCard } from '@/components/ui/section-card';
import { Select } from '@/components/ui/select';
import {
  compatibleCountUnits,
  currencyDigits,
  displayMoney,
  formatQuantity,
  formatUnitCostMinor,
  fromMinor,
  purchaseAmountPreview,
  toMinor,
  unitLabel,
} from './format';
import { InventoryError, InventoryLoading, useInventoryLabels } from './ui';
import type { InventoryItem, InventoryScope, Page, VendorItem } from './types';

type LinkedPackage = VendorItem & {
  sku: string;
  item_active: boolean;
  enabled: boolean;
  preferred: boolean;
  vendor_code: string;
};
type PackageDraft = {
  item: Pick<
    InventoryItem,
    'id' | 'name' | 'name_ar' | 'sku' | 'base_unit' | 'active'
  >;
  original?: LinkedPackage;
  label: string;
  unit: string;
  quantity: string;
  price: string;
  preferred: boolean;
  enabled: boolean;
  dirty: boolean;
};

export function useSupplierPackages(
  scope: InventoryScope,
  supplierId?: string,
) {
  const { currency, organization_id: org } = scope.organization;
  const [draft, setDraft] = useState<PackageDraft[] | null>(null);
  const [editor, setEditor] = useState<{
    editing: boolean;
    row?: PackageDraft;
  } | null>(null);
  const linked = useQuery({
    queryKey: [
      'inventory',
      scope.userId,
      org,
      scope.branchId,
      'supplier-packages',
      supplierId,
    ],
    enabled: !!supplierId,
    async queryFn() {
      const all: LinkedPackage[] = [];
      for (let page = 1; ; page++) {
        const { data, error } = await supabase.rpc('inventory_read', {
          p_org: org,
          p_branch: scope.branchId,
          p_view: 'vendor_items_edit',
          p_id: supplierId,
          p_page: page,
        });
        if (error) throw error;
        const result = data as Page<LinkedPackage>;
        all.push(...result.rows);
        if (all.length >= result.total)
          return all.map((row): PackageDraft => ({
            item: {
              id: row.item_id,
              name: row.name,
              name_ar: row.name_ar,
              sku: row.sku,
              base_unit: row.base_unit,
              active: row.item_active,
            },
            original: row,
            label: row.purchase_label,
            unit: row.unit_id,
            quantity: String(row.pack_size),
            price: fromMinor(row.quoted_cost_minor, currency),
            preferred: row.preferred,
            enabled: row.enabled,
            dirty: false,
          }));
        if (!result.rows.length)
          throw new Error('Incomplete supplier package list');
      }
    },
  });
  const rows = draft ?? linked.data ?? [];
  return {
    rows,
    setDraft,
    editor,
    setEditor,
    loading: !!supplierId && linked.isPending,
    error: linked.error,
    retry: linked.refetch,
    changes: () =>
      rows.flatMap<Record<string, unknown>>((row) => {
        if (!row.dirty) return [];
        const identity = {
          item_id: row.item.id,
          ...(row.original ? { version: row.original.version } : {}),
        };
        if (!row.enabled)
          return row.original?.enabled ? [{ ...identity, remove: true }] : [];
        return [
          {
            ...identity,
            purchase_label: row.label.trim(),
            unit_id: row.unit,
            pack_size: row.quantity,
            quoted_cost_minor: toMinor(row.price, currency),
            vendor_code: row.original?.vendor_code ?? '',
            preferred: row.preferred,
          },
        ];
      }),
  };
}

export function SupplierPackages({
  scope,
  state,
  active,
  busy,
}: {
  scope: InventoryScope;
  state: ReturnType<typeof useSupplierPackages>;
  active: boolean;
  busy: boolean;
}) {
  const { label, isArabic, language } = useInventoryLabels();
  const { currency, organization_id: org } = scope.organization;
  const { editor, setEditor } = state;
  const entry = editor?.row;
  const locked = busy || !!editor;
  const itemName = (item: PackageDraft['item']) =>
    isArabic && item.name_ar ? item.name_ar : item.name;
  const optionLabel = (item: PackageDraft['item']) =>
    `${itemName(item)} (${item.sku})`;
  const moneyRule = {
    kind: 'money',
    currency,
    allowZero: true,
    fractionalMinor: true,
  } as const;
  const quantityRule = { kind: 'quantity', unit: entry?.unit } as const;
  const maxQuantity = '999999.999999';
  const valid =
    !!entry &&
    entry.label.trim().length > 0 &&
    entry.label.trim().length <= 60 &&
    !validateNumericValue(entry.quantity, quantityRule, {
      required: true,
      max: maxQuantity,
    }) &&
    !validateNumericValue(entry.price, moneyRule, { required: true }) &&
    purchaseAmountPreview(entry.price, currency) !== null;
  const change = (fields: Partial<PackageDraft>) => {
    if (editor && entry) setEditor({ ...editor, row: { ...entry, ...fields } });
  };
  function choose(item: PackageDraft['item']) {
    if (!item.active || state.rows.some((row) => row.item.id === item.id))
      return;
    setEditor({
      editing: false,
      row: {
        item,
        label: '',
        unit: compatibleCountUnits(item.base_unit).at(-1)!,
        quantity: '1',
        price: '',
        preferred: false,
        enabled: true,
        dirty: true,
      },
    });
  }
  function commit() {
    if (busy || !active || !valid || !entry) return;
    const next = {
      ...entry,
      label: entry.label.trim(),
      enabled: true,
      dirty: true,
    };
    state.setDraft(
      editor?.editing
        ? state.rows.map((row) => (row.item.id === next.item.id ? next : row))
        : [...state.rows, next],
    );
    setEditor(null);
  }
  function remove(row: PackageDraft) {
    state.setDraft(
      row.original
        ? state.rows.map((candidate) =>
            candidate === row
              ? { ...row, enabled: false, dirty: true }
              : candidate,
          )
        : state.rows.filter((candidate) => candidate !== row),
    );
  }
  function priceMinor(row: PackageDraft) {
    return row.price === ''
      ? NaN
      : Number(row.price) * 10 ** currencyDigits(currency);
  }
  function unitCost(row: PackageDraft) {
    const cost = priceMinor(row) / Number(row.quantity);
    if (!Number.isFinite(cost) || Number(row.quantity) <= 0) return '—';
    const unit = unitLabel(row.unit, isArabic, 'full');
    return label(
      `${formatUnitCostMinor(cost, currency, language)} لكل ${unit}`,
      `${formatUnitCostMinor(cost, currency, language)} per ${unit}`,
    );
  }

  return (
    <SectionCard
      title={label('أصناف المخزون المورّدة', 'Supplied Inventory Items')}
      icon="inventory"
      className="min-w-0"
      bodyClassName="grid min-w-0 gap-3"
      actions={
        active &&
        !state.loading &&
        !state.error && (
          <UIButton
            size="xs"
            tone="secondary"
            leadingIcon="plus"
            disabled={locked}
            onClick={() => setEditor({ editing: false })}
          >
            {label('إضافة صنف', 'Add Item')}
          </UIButton>
        )
      }
    >
      {state.loading && <InventoryLoading />}
      <InventoryError error={state.error} retry={state.retry} />
      {editor && (
        <fieldset
          disabled={busy || !active}
          className="grid min-w-0 gap-3 rounded-xl border border-[#EFE9E3] bg-[#FAF7F4] p-3"
        >
          <div className="grid gap-1.5">
            <span className="text-xs font-bold">
              {label('صنف المخزون', 'Inventory item')}
            </span>
            {editor.editing && entry ? (
              <strong className="text-sm">{optionLabel(entry.item)}</strong>
            ) : (
              <SearchableSelect<PackageDraft['item']>
                queryKey={[
                  'inventory',
                  scope.userId,
                  org,
                  scope.branchId,
                  'supplier-item-picker',
                ]}
                value={entry?.item}
                onSelect={choose}
                optionLabel={optionLabel}
                excluded={new Set(state.rows.map((row) => row.item.id))}
                loadPage={async (search, page) => {
                  const { data, error } = await supabase.rpc('inventory_read', {
                    p_org: org,
                    p_branch: scope.branchId,
                    p_view: 'items',
                    p_filter: 'active',
                    p_search: search,
                    p_page: page,
                  });
                  if (error) throw error;
                  return data as Page<InventoryItem>;
                }}
              />
            )}
          </div>
          {entry && (
            <>
              <Field
                label={label('نوع عبوة الشراء', 'Purchase package type')}
                required
              >
                <TextInput
                  required
                  maxLength={60}
                  value={entry.label}
                  placeholder={label(
                    'كيس، كرتونة، علبة أو زجاجة',
                    'Bag, carton, box, or bottle',
                  )}
                  onChange={(e) => change({ label: e.target.value })}
                />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field
                  label={label(
                    'كمية الصنف داخل العبوة',
                    'Quantity per package',
                  )}
                  required
                >
                  <TextInput
                    required
                    type="number"
                    numeric={quantityRule}
                    max={maxQuantity}
                    value={entry.quantity}
                    onChange={(e) => change({ quantity: e.target.value })}
                  />
                </Field>
                <Field
                  label={label('وحدة القياس', 'Measurement unit')}
                  required
                >
                  <Select
                    value={entry.unit}
                    onChange={(e) =>
                      change({ unit: e.target.value, quantity: '' })
                    }
                  >
                    {compatibleCountUnits(entry.item.base_unit).map((unit) => (
                      <option key={unit} value={unit}>
                        {unitLabel(unit, isArabic, 'full')}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field
                label={label('سعر العبوة الواحدة', 'Price per package')}
                required
              >
                <TextInput
                  required
                  type="number"
                  numeric={moneyRule}
                  suffix={currency}
                  value={entry.price}
                  onChange={(e) => change({ price: e.target.value })}
                />
              </Field>
              <Checkbox
                checked={entry.preferred}
                onChange={(e) => change({ preferred: e.target.checked })}
                label={label(
                  'المورد المفضل لهذا الصنف',
                  'Preferred supplier for this item',
                )}
              />
              <p className="text-xs font-bold">
                <bdi>{unitCost(entry)}</bdi>
              </p>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <UIButton size="sm" disabled={!valid} onClick={commit}>
              {editor.editing
                ? label('تحديث الصنف', 'Update Item')
                : label('إضافة للجدول', 'Add to List')}
            </UIButton>
            <UIButton
              size="sm"
              tone="secondary"
              onClick={() => setEditor(null)}
            >
              {label('إلغاء', 'Cancel')}
            </UIButton>
          </div>
        </fieldset>
      )}
      <DataTable<PackageDraft>
        rows={state.rows}
        getRowKey={(row) => row.item.id}
        empty={label('لا توجد أصناف مرتبطة', 'No linked items')}
        className="[&_table]:!min-w-0 [&_td]:!px-2 [&_td]:!py-2 [&_th]:!px-2"
        columns={[
          {
            key: 'item',
            header: label('الصنف', 'Item'),
            cell: (row) => (
              <>
                <strong>{itemName(row.item)}</strong>
                <small className="block text-[#7A6E68]">
                  <bdi>{row.item.sku}</bdi>
                </small>
                {!row.enabled && (
                  <small>{label('الربط غير نشط', 'Link inactive')}</small>
                )}
              </>
            ),
          },
          {
            key: 'pack',
            header: label('العبوة', 'Package'),
            cell: (row) => (
              <>
                {row.label}
                <small className="block text-[#7A6E68]">
                  <bdi>
                    {formatQuantity(row.quantity, language, 6)}{' '}
                    {unitLabel(row.unit, isArabic)}
                  </bdi>
                </small>
              </>
            ),
          },
          {
            key: 'price',
            header: label('السعر', 'Price'),
            cell: (row) => (
              <>
                <bdi>{displayMoney(priceMinor(row), currency, language)}</bdi>
                <small className="block text-[#7A6E68]">
                  <bdi>{unitCost(row)}</bdi>
                </small>
                {row.enabled && row.preferred && (
                  <small className="block font-bold text-[#741F28]">
                    {label('مورد مفضل', 'Preferred supplier')}
                  </small>
                )}
              </>
            ),
          },
          {
            key: 'actions',
            header: label('الإجراءات', 'Actions'),
            cell: (row) => (
              <div className="flex flex-wrap gap-1">
                {active && row.item.active && (
                  <UIButton
                    tone="quiet"
                    size="xs"
                    disabled={locked}
                    onClick={() =>
                      setEditor({ editing: true, row: { ...row } })
                    }
                  >
                    {row.enabled
                      ? label('تعديل', 'Edit')
                      : label('استعادة الربط', 'Restore link')}
                  </UIButton>
                )}
                {row.enabled && (
                  <UIButton
                    tone="quiet"
                    size="xs"
                    disabled={locked}
                    onClick={() => remove(row)}
                  >
                    {label('إزالة', 'Remove')}
                  </UIButton>
                )}
              </div>
            ),
          },
        ]}
      />
    </SectionCard>
  );
}
