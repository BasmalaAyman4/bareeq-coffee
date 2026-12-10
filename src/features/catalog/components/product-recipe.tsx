import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { SearchableSelect } from '@/features/inventory/searchable-select';
import {
  compatibleCountUnits,
  displayMoney,
  formatQuantity,
  shiftDecimal,
  unitLabel,
  unitScale,
  formatPercentage,
} from '@/features/inventory/format';
import {
  InventoryError,
  InventoryLoading,
  useInventoryLabels,
} from '@/features/inventory/ui';
import type {
  InventoryItem,
  InventoryScope,
  Page,
} from '@/features/inventory/types';
import { UIButton } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { SectionCard } from '@/components/ui/section-card';
import { TextInput } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { DataTable } from '@/components/ui/table';
import { validateNumericValue } from '@/lib/numeric-input';

export type RecipeIngredient = {
  replaces_item_id?: string | null;
  replacement_name?: string | null;
  item_id: string;
  name: string;
  name_ar?: string;
  base_unit: string;
  quantity: string | number;
  unit_cost_minor?: string | number | null;
  active?: boolean;
};
export type BaseRecipe = {
  version: number;
  tracked: boolean;
  ingredients: RecipeIngredient[];
};

export function ProductRecipe({
  scope,
  recipe,
  price,
  update,
  busy,
  loading,
  error,
  onEditing,
  showProfit,
}: {
  scope: InventoryScope;
  recipe?: BaseRecipe;
  price: number;
  update: (lines: RecipeIngredient[]) => void;
  busy: boolean;
  loading: boolean;
  error: unknown;
  onEditing: (open: boolean) => void;
  showProfit: boolean;
}) {
  const { label, language, isArabic } = useInventoryLabels();
  const { currency, organization_id: org } = scope.organization;
  const [entry, setEntry] = useState<{
    item?: RecipeIngredient;
    quantity: string;
    unit: string;
    editing: boolean;
  } | null>(null);
  const lines = recipe?.ingredients ?? [];
  const money = (value: number) => displayMoney(value, currency, language);
  const cost = (row: RecipeIngredient) =>
    row.unit_cost_minor == null || row.active === false
      ? null
      : Number(row.quantity) * Number(row.unit_cost_minor);
  const estimate =
    lines.length && lines.every((row) => cost(row) !== null)
      ? lines.reduce((sum, row) => sum + cost(row)!, 0)
      : null;
  const profit = estimate === null ? null : price - estimate;
  const name = (row: RecipeIngredient) =>
    isArabic && row.name_ar ? row.name_ar : row.name;
  async function loadIngredients(search: string, page: number) {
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
  }
  const rule = {
    kind: 'quantity',
    unit: entry?.unit,
    baseUnit: entry?.item?.base_unit,
    factor: 10 ** unitScale(entry?.unit ?? ''),
  } as const;
  const valid =
    !!entry?.item &&
    !validateNumericValue(entry.quantity, rule, { required: true }) &&
    Number(entry.quantity) * 10 ** unitScale(entry.unit) < 1000000;
  function open(next: typeof entry) {
    setEntry(next);
    onEditing(!!next);
  }
  function apply() {
    if (!entry?.item || !valid) return;
    const item = {
      ...entry.item,
      quantity: shiftDecimal(entry.quantity, unitScale(entry.unit)),
    };
    update(
      entry.editing
        ? lines.map((row) => (row.item_id === item.item_id ? item : row))
        : [...lines, item],
    );
    open(null);
  }
  return (
    <SectionCard
      title={label('الوصفة ومكونات المنتج', 'Recipe & Ingredients')}
      icon="recipes"
      className="lg:col-span-12"
      bodyClassName="grid gap-3"
      actions={
        recipe?.tracked && (
          <UIButton
            size="xs"
            tone="secondary"
            leadingIcon="plus"
            disabled={busy || !!entry || lines.length >= 100}
            onClick={() => open({ quantity: '', unit: '', editing: false })}
          >
            {label('إضافة مكون', 'Add Ingredient')}
          </UIButton>
        )
      }
    >
      {loading ? (
        <InventoryLoading />
      ) : error ? (
        <InventoryError error={error} />
      ) : recipe && !recipe.tracked ? (
        <div className="grid justify-items-start gap-2">
          <p>
            {label(
              'هذا المنتج مستثنى من تتبع المخزون بموجب إعداده الحالي.',
              'This product has an existing inventory tracking exemption.',
            )}
          </p>
          <UIButton
            size="xs"
            tone="secondary"
            disabled={busy}
            onClick={() => update([])}
          >
            {label('تفعيل تتبع المخزون', 'Enable inventory tracking')}
          </UIButton>
        </div>
      ) : (
        <>
          {entry && (
            <div className="grid gap-3 rounded-xl bg-[#FAF7F4] p-3">
              {entry.editing && entry.item ? (
                <strong>{name(entry.item)}</strong>
              ) : (
                <SearchableSelect<InventoryItem>
                  queryKey={[
                    'inventory',
                    scope.userId,
                    org,
                    scope.branchId,
                    'recipe-ingredients',
                  ]}
                  loadPage={loadIngredients}
                  excluded={new Set(lines.map((row) => row.item_id))}
                  optionLabel={(item) =>
                    `${isArabic && item.name_ar ? item.name_ar : item.name} (${item.sku})`
                  }
                  value={undefined}
                  onSelect={(item) =>
                    open({
                      item: {
                        item_id: item.id,
                        name: item.name,
                        name_ar: item.name_ar,
                        base_unit: item.base_unit,
                        quantity: '',
                        unit_cost_minor: item.unit_cost_minor,
                        active: item.active,
                      },
                      quantity: '',
                      unit: item.base_unit,
                      editing: false,
                    })
                  }
                />
              )}
              {entry.item && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {!entry.editing && (
                    <strong className="sm:col-span-2">
                      {name(entry.item)}
                    </strong>
                  )}
                  <Field
                    label={label('الكمية المطلوبة', 'Required quantity')}
                    required
                  >
                    <TextInput
                      type="number"
                      value={entry.quantity}
                      numeric={rule}
                      onChange={(e) =>
                        setEntry({ ...entry, quantity: e.target.value })
                      }
                    />
                  </Field>
                  <Field label={label('وحدة القياس', 'Measurement unit')}>
                    <Select
                      value={entry.unit}
                      onChange={(e) =>
                        setEntry({
                          ...entry,
                          unit: e.target.value,
                          quantity: '',
                        })
                      }
                    >
                      {compatibleCountUnits(entry.item.base_unit).map(
                        (unit) => (
                          <option key={unit} value={unit}>
                            {unitLabel(unit, isArabic, 'full')}
                          </option>
                        ),
                      )}
                    </Select>
                  </Field>
                </div>
              )}
              {!showProfit && entry.item && (
                <div className="grid gap-2">
                  <span className="text-xs font-bold">
                    {label(
                      'مكون بديل (اختياري)',
                      'Ingredient to replace (optional)',
                    )}
                  </span>
                  {entry.item.replaces_item_id && (
                    <div className="flex items-center gap-2">
                      <span>
                        {entry.item.replacement_name ??
                          entry.item.replaces_item_id}
                      </span>
                      <UIButton
                        size="xs"
                        tone="quiet"
                        onClick={() =>
                          setEntry({
                            ...entry,
                            item: {
                              ...entry.item!,
                              replaces_item_id: null,
                              replacement_name: null,
                            },
                          })
                        }
                      >
                        {label('إزالة الاستبدال', 'Clear replacement')}
                      </UIButton>
                    </div>
                  )}
                  <SearchableSelect<InventoryItem>
                    queryKey={[
                      'inventory',
                      scope.userId,
                      org,
                      scope.branchId,
                      'recipe-ingredients',
                    ]}
                    loadPage={loadIngredients}
                    excluded={new Set([entry.item.item_id])}
                    optionLabel={(item) =>
                      `${isArabic && item.name_ar ? item.name_ar : item.name} (${item.sku})`
                    }
                    onSelect={(item) =>
                      setEntry({
                        ...entry,
                        item: {
                          ...entry.item!,
                          replaces_item_id: item.id,
                          replacement_name:
                            isArabic && item.name_ar ? item.name_ar : item.name,
                        },
                      })
                    }
                  />
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <UIButton size="sm" disabled={!valid} onClick={apply}>
                  {entry.editing
                    ? label('تحديث المكون', 'Update Ingredient')
                    : label('إضافة للجدول', 'Add to List')}
                </UIButton>
                <UIButton size="sm" tone="secondary" onClick={() => open(null)}>
                  {label('إلغاء', 'Cancel')}
                </UIButton>
              </div>
            </div>
          )}
          <DataTable
            rows={lines}
            getRowKey={(row) => row.item_id}
            empty={label('لا توجد مكونات', 'No ingredients added')}
            columns={[
              {
                key: 'item',
                header: label('صنف المخزون', 'Inventory item'),
                cell: (row) => name(row),
              },
              {
                key: 'quantity',
                header: label('الكمية لكل منتج', 'Quantity per product'),
                cell: (row) => (
                  <bdi>
                    {formatQuantity(row.quantity, language, 6)}{' '}
                    {unitLabel(row.base_unit, isArabic)}
                  </bdi>
                ),
              },
              {
                key: 'cost',
                header: label('التكلفة المقدرة', 'Estimated cost'),
                cell: (row) => (
                  <bdi>{cost(row) === null ? '—' : money(cost(row)!)}</bdi>
                ),
              },
              {
                key: 'actions',
                header: label('الإجراءات', 'Actions'),
                cell: (row) => (
                  <div className="flex gap-1">
                    <UIButton
                      size="xs"
                      tone="quiet"
                      disabled={busy || !!entry}
                      onClick={() =>
                        open({
                          item: row,
                          quantity: String(row.quantity),
                          unit: row.base_unit,
                          editing: true,
                        })
                      }
                    >
                      {label('تعديل', 'Edit')}
                    </UIButton>
                    <UIButton
                      size="xs"
                      tone="quiet"
                      disabled={busy || !!entry}
                      onClick={() =>
                        update(
                          lines.filter((line) => line.item_id !== row.item_id),
                        )
                      }
                    >
                      {label('إزالة', 'Remove')}
                    </UIButton>
                  </div>
                ),
              },
            ]}
          />
          {showProfit && (
            <dl className="grid gap-2 rounded-xl bg-[#FAF7F4] p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              {[
                [label('سعر البيع', 'Selling price'), money(price)],
                [
                  label('تكلفة الوصفة المقدرة', 'Estimated recipe cost'),
                  estimate === null ? '—' : money(estimate),
                ],
                [
                  label('مجمل الربح المقدر', 'Estimated gross profit'),
                  profit === null ? '—' : money(profit),
                ],
                [
                  label('هامش مجمل الربح', 'Gross profit margin'),
                  profit === null || price <= 0
                    ? '—'
                    : formatPercentage((profit / price) * 100, language),
                ],
              ].map(([title, value]) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd className="!m-0 font-bold">
                    <bdi>{value}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <p className="text-xs text-[#7A6E68]">
            {label(
              'التكلفة تقديرية حسب مخزون الفرع، ومجمل الربح قبل مصروفات التشغيل.',
              'Estimates use this branch’s inventory costs. Gross profit excludes operating expenses.',
            )}
          </p>
        </>
      )}
    </SectionCard>
  );
}
