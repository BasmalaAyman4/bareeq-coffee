import { useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { UIButton } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { TextArea } from '@/components/ui/textarea';
import { Select } from '@/components/ui/select';
import { SectionCard } from '@/components/ui/section-card';
import { PageHeader } from '@/components/ui/page-header';
import { NoticeBanner } from '@/components/ui/feedback';
import { DataTable } from '@/components/ui/table';
import { validateNumericValue } from '@/lib/numeric-input';
import {
  displayMoney,
  formatInventoryQuantity,
  formatQuantity,
  fromMinor,
  purchaseLinePreview,
  toMinor,
} from './format';
import { useInventoryCommand } from './hooks';
import { SearchableSelect } from './searchable-select';
import { FormActions, InventoryError, useInventoryLabels } from './ui';
import type { InventoryScope, Page, Vendor, VendorItem } from './types';

type Package = VendorItem & { sku: string };
type Line = { item: Package; quantity: string; price: string };

export function DirectPurchase({
  scope,
  vendor: initialVendor,
  onDone,
  onCancel,
}: {
  scope: InventoryScope;
  vendor?: Vendor;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { label, language, isArabic } = useInventoryLabels();
  const {
    currency,
    organization_id: org,
    branches,
    timezone,
  } = scope.organization;
  const [branch, setBranch] = useState(scope.branchId);
  const [vendor, setVendor] = useState(initialVendor);
  const [lines, setLines] = useState<Line[]>([]);
  const [editor, setEditor] = useState<{
    item?: Package;
    quantity: string;
    price: string;
    editing: boolean;
  } | null>(null);
  const command = useInventoryCommand(
    { ...scope, branchId: branch },
    'record_purchase',
  );
  const [date] = useState(() =>
    new Intl.DateTimeFormat('sv-SE', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date()),
  );
  const itemName = (item: Package) =>
    isArabic && item.name_ar ? item.name_ar : item.name;
  const money = (value: number) => displayMoney(value, currency, language);
  const preview = (line: Line) =>
    purchaseLinePreview(
      line.quantity,
      line.price,
      '0',
      '0',
      line.item.base_factor,
      line.item.base_unit,
      currency,
    );
  const priceRule = {
    kind: 'money',
    currency,
    allowZero: true,
    fractionalMinor: true,
  } as const;
  const quantityRule = {
    kind: 'quantity',
    baseUnit: editor?.item?.base_unit,
    factor: editor?.item?.base_factor,
  } as const;
  const ready =
    !!editor?.item &&
    !!preview({ ...editor, item: editor.item }) &&
    !validateNumericValue(editor.quantity, quantityRule, { required: true }) &&
    !validateNumericValue(editor.price, priceRule, { required: true });
  const total = lines.reduce(
    (sum, line) => sum + (preview(line)?.totalMinor ?? 0),
    0,
  );
  async function loadPage<Row>(
    view: string,
    search: string,
    page: number,
    id?: string,
  ) {
    const { data, error } = await supabase.rpc('inventory_read', {
      p_org: org,
      p_branch: branch,
      p_view: view,
      p_search: search,
      p_page: page,
      p_id: id ?? null,
    });
    if (error) throw error;
    return data as Page<Row>;
  }
  function applyLine() {
    if (!editor?.item || !ready) return;
    const line = {
      item: editor.item,
      quantity: editor.quantity,
      price: editor.price,
    };
    setLines(
      editor.editing
        ? lines.map((row) =>
            row.item.item_id === line.item.item_id ? line : row,
          )
        : [...lines, line],
    );
    setEditor(null);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (command.isPending || editor || !vendor || !lines.length) return;
    const data = new FormData(event.currentTarget);
    try {
      if (
        await command.execute('purchase.record', {
          vendor_id: vendor.id,
          branch_id: branch,
          purchase_date: data.get('purchase_date'),
          reference: data.get('reference'),
          notes: data.get('notes'),
          items: lines.map((line) => ({
            item_id: line.item.item_id,
            quantity: line.quantity,
            unit_cost_minor: toMinor(line.price, currency),
            package_version: line.item.version,
          })),
        })
      )
        onDone();
    } catch {
      /* The command owns its error state. */
    }
  }
  return (
    <section className="grid gap-5">
      <PageHeader
        icon="purchases"
        title={label('تسجيل عملية شراء جديدة', 'Record New Purchase')}
        backAction={onCancel}
      />
      <NoticeBanner tone="info" icon="info">
        {label(
          'عند الحفظ، تُسجّل عملية الشراء وتُضاف الكميات إلى مخزون الفرع فورًا.',
          'Saving records the purchase and immediately adds the quantities to this branch’s inventory.',
        )}
      </NoticeBanner>
      <form className="grid gap-5" onSubmit={save}>
        <fieldset
          disabled={command.isPending}
          className="grid min-w-0 gap-5 border-0 p-0"
        >
          <SectionCard
            title={label('بيانات الشراء', 'Purchase Information')}
            icon="purchases"
            bodyClassName="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            <div className="grid gap-1 text-xs font-bold">
              <span>{label('المورد', 'Supplier')}</span>
              <SearchableSelect
                queryKey={[
                  'inventory',
                  scope.userId,
                  org,
                  branch,
                  'direct-suppliers',
                ]}
                value={vendor}
                optionLabel={(row) => row.name}
                excluded={new Set<string>()}
                isDisabled={(row) => !row.active}
                labels={{
                  field: label('المورد', 'Supplier'),
                  placeholder: label('اختر موردًا', 'Select supplier'),
                  search: label('ابحث عن مورد', 'Search suppliers'),
                }}
                loadPage={(search, page) =>
                  loadPage<Vendor>('vendors', search, page)
                }
                onSelect={(next) => {
                  if (editor || lines.length) return;
                  setVendor(next);
                }}
                disabled={!!editor || !!lines.length}
              />
            </div>
            <Field label={label('الفرع', 'Branch')} required>
              <Select
                value={branch}
                onChange={(event) => setBranch(event.target.value)}
                disabled={!!editor}
              >
                {branches.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={label('تاريخ الشراء', 'Purchase date')} required>
              <TextInput
                type="date"
                name="purchase_date"
                required
                defaultValue={date}
              />
            </Field>
            <Field
              label={label(
                'رقم فاتورة المورد / المرجع',
                'Supplier invoice / reference',
              )}
            >
              <TextInput name="reference" maxLength={120} />
            </Field>
            <Field
              label={label('ملاحظات اختيارية', 'Optional notes')}
              className="lg:col-span-2"
            >
              <TextArea name="notes" maxLength={1000} />
            </Field>
          </SectionCard>
          <SectionCard
            title={label('الأصناف المشتراة', 'Purchased Items')}
            icon="inventory"
            bodyClassName="grid gap-3"
            actions={
              <UIButton
                size="xs"
                tone="secondary"
                leadingIcon="plus"
                disabled={!vendor || !!editor || lines.length >= 100}
                onClick={() =>
                  setEditor({ quantity: '1', price: '', editing: false })
                }
              >
                {label('إضافة صنف', 'Add Item')}
              </UIButton>
            }
          >
            {editor && (
              <div className="grid gap-3 rounded-xl border border-[#EFE9E3] bg-[#FAF7F4] p-3">
                {editor.editing && editor.item ? (
                  <strong>{itemName(editor.item)}</strong>
                ) : (
                  <SearchableSelect
                    queryKey={[
                      'inventory',
                      scope.userId,
                      org,
                      branch,
                      'direct-packages',
                      vendor?.id,
                    ]}
                    loadPage={async (search, page) => {
                      const result = await loadPage<Package>(
                        'vendor_items',
                        search,
                        page,
                        vendor?.id,
                      );
                      return {
                        ...result,
                        rows: result.rows.map((row) => ({
                          ...row,
                          id: row.item_id,
                        })),
                      };
                    }}
                    value={
                      editor.item
                        ? { ...editor.item, id: editor.item.item_id }
                        : undefined
                    }
                    excluded={new Set(lines.map((row) => row.item.item_id))}
                    optionLabel={(row) =>
                      `${itemName(row)} (${row.sku}) · ${row.purchase_label}`
                    }
                    onSelect={(item) =>
                      setEditor({
                        ...editor,
                        item,
                        quantity: '1',
                        price: fromMinor(item.quoted_cost_minor, currency),
                      })
                    }
                  />
                )}
                {editor.item && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label={label(
                        `العدد · ${editor.item.purchase_label}`,
                        `Package count · ${editor.item.purchase_label}`,
                      )}
                      required
                    >
                      <TextInput
                        type="number"
                        numeric={quantityRule}
                        required
                        value={editor.quantity}
                        onChange={(event) =>
                          setEditor({ ...editor, quantity: event.target.value })
                        }
                      />
                    </Field>
                    <Field
                      label={label(
                        `سعر العبوة · ${editor.item.purchase_label}`,
                        `Price per package · ${editor.item.purchase_label}`,
                      )}
                      required
                    >
                      <TextInput
                        type="number"
                        numeric={priceRule}
                        suffix={currency}
                        required
                        value={editor.price}
                        onChange={(event) =>
                          setEditor({ ...editor, price: event.target.value })
                        }
                      />
                    </Field>
                  </div>
                )}
                <div className="flex gap-2">
                  <UIButton size="sm" disabled={!ready} onClick={applyLine}>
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
              </div>
            )}
            <DataTable
              rows={lines}
              getRowKey={(row) => row.item.item_id}
              empty={label('لا توجد أصناف مضافة', 'No items added')}
              columns={[
                {
                  key: 'item',
                  header: label('الصنف', 'Inventory item'),
                  cell: (row) => (
                    <>
                      <strong>{itemName(row.item)}</strong>
                      <small className="block">{row.item.sku}</small>
                    </>
                  ),
                },
                {
                  key: 'pack',
                  header: label('عبوة الشراء', 'Purchase package'),
                  cell: (row) => (
                    <>
                      {row.item.purchase_label}
                      <small className="block">
                        <bdi>
                          {formatInventoryQuantity(
                            row.item.base_factor,
                            row.item.base_unit,
                            language,
                          )}
                        </bdi>
                      </small>
                    </>
                  ),
                },
                {
                  key: 'quantity',
                  header: label('عدد العبوات / الكمية', 'Packages / quantity'),
                  cell: (row) => (
                    <>
                      <bdi>{formatQuantity(row.quantity, language, 6)}</bdi>
                      <small className="block">
                        <bdi>
                          {formatInventoryQuantity(
                            preview(row)!.baseQuantity,
                            row.item.base_unit,
                            language,
                          )}
                        </bdi>
                      </small>
                    </>
                  ),
                },
                {
                  key: 'price',
                  header: label('سعر العبوة', 'Package price'),
                  cell: (row) => (
                    <bdi>{money(preview(row)!.packagePriceMinor)}</bdi>
                  ),
                },
                {
                  key: 'total',
                  header: label('إجمالي الصنف', 'Item total'),
                  cell: (row) => <bdi>{money(preview(row)!.totalMinor)}</bdi>,
                },
                {
                  key: 'actions',
                  header: label('الإجراءات', 'Actions'),
                  cell: (row) => (
                    <div className="flex gap-1">
                      <UIButton
                        tone="quiet"
                        size="xs"
                        disabled={!!editor}
                        onClick={() => setEditor({ ...row, editing: true })}
                      >
                        {label('تعديل', 'Edit')}
                      </UIButton>
                      <UIButton
                        tone="quiet"
                        size="xs"
                        disabled={!!editor}
                        onClick={() =>
                          setLines(lines.filter((line) => line !== row))
                        }
                      >
                        {label('إزالة', 'Remove')}
                      </UIButton>
                    </div>
                  ),
                },
              ]}
            />
          </SectionCard>
          <SectionCard
            title={label('ملخص الشراء', 'Purchase Summary')}
            bodyClassName="flex flex-wrap justify-between gap-3"
          >
            <span>
              {label('عدد الأصناف', 'Distinct items')}{' '}
              <bdi>{formatQuantity(lines.length, language)}</bdi>
            </span>
            <strong>
              {label('إجمالي الشراء', 'Total purchase amount')}{' '}
              <bdi>{money(total)}</bdi>
            </strong>
          </SectionCard>
        </fieldset>
        <InventoryError error={command.error} />
        <FormActions
          busy={command.isPending}
          disabled={!!editor || !vendor || !lines.length}
          onCancel={onCancel}
        >
          {label('حفظ عملية الشراء', 'Save Purchase')}
        </FormActions>
      </form>
    </section>
  );
}
