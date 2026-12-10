import { useMemo, useState, type FormEvent } from 'react';
import { isStaffAccessDenied } from '@/features/auth/hooks/staff-session-policy';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SearchInput } from '@/components/ui/search-input';
import { Checkbox } from '@/components/ui/checkbox';
import { UIButton } from '@/components/ui/button';
import { SectionCard } from '@/components/ui/section-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { NoticeBanner } from '@/components/ui/feedback';
import { DataTable } from '@/components/ui/table';
import { ProgressRing } from '@/components/ui/charts';
import { AppIcon } from '@/components/ui/icon';
import {
  useDebouncedSearch,
  useInventoryCommand,
  useInventoryRead,
} from './hooks';
import {
  decimalDifference,
  displayMoney,
  fromMinor,
  toMinor,
  formatQuantity,
  formatInventoryQuantity,
  purchaseAmountPreview,
  purchaseLinePreview,
} from './format';
import {
  FormActions,
  InventoryError,
  InventoryLoading,
  InventoryPager,
  statusBadgeTone,
  statusLabel,
  useInventoryLabels,
} from './ui';
import type {
  InventoryScope,
  Page,
  Purchase,
  PurchaseLine,
  ReceiptLine,
  Vendor,
  VendorItem,
} from './types';

type DraftLine = {
  item: VendorItem;
  quantity: string;
  price: string;
  discount: string;
  tax: string;
};

export function PurchaseForm({
  scope,
  vendor: initialVendor,
  onDone,
  onCancel,
}: {
  scope: InventoryScope;
  vendor?: Vendor;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const { label, isArabic, language } = useInventoryLabels();
  const [selectedVendorId, setSelectedVendorId] = useState(
    initialVendor?.id ?? '',
  );
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [extra, setExtra] = useState('0');

  const vendors = useInventoryRead<Page<Vendor>>(
    scope,
    'vendors',
    1,
    '',
    null,
    '',
    !initialVendor,
  );
  const activeVendor =
    initialVendor ??
    (selectedVendorId
      ? vendors.data?.rows.find((v) => v.id === selectedVendorId && v.active)
      : vendors.data?.rows.find((v) => v.active));

  const vendorId = activeVendor?.id ?? '';

  const items = useInventoryRead<Page<VendorItem>>(
    scope,
    'vendor_items',
    page,
    useDebouncedSearch(search),
    vendorId || null,
    '',
    !!vendorId,
  );

  const command = useInventoryCommand(scope);
  const currency = scope.organization.currency;
  const quantityText = (value: string | number) =>
    formatQuantity(value, language);
  const moneyText = (value: string | number) =>
    displayMoney(value, currency, language);
  const previews = useMemo(
    () =>
      lines.map((line) =>
        purchaseLinePreview(
          line.quantity,
          line.price,
          line.discount,
          line.tax,
          line.item.base_factor,
          line.item.base_unit,
          currency,
        ),
      ),
    [lines, currency],
  );
  const parsedExtra = purchaseAmountPreview(extra, currency);
  const extraMinor = parsedExtra ?? 0;
  const summary = previews.reduce(
    (s, row) =>
      row
        ? {
            subtotal: s.subtotal + row.subtotalMinor,
            discounts: s.discounts + row.discountMinor,
            taxes: s.taxes + row.taxMinor,
            total: s.total + row.totalMinor,
          }
        : s,
    { subtotal: 0, discounts: 0, taxes: 0, total: 0 },
  );
  const valid =
    !!vendorId &&
    lines.length > 0 &&
    previews.every(Boolean) &&
    parsedExtra !== null &&
    !(extraMinor > 0 && summary.total === 0);

  function update(
    index: number,
    key: 'quantity' | 'price' | 'discount' | 'tax',
    value: string,
  ) {
    setLines((old) =>
      old.map((line, i) => (i === index ? { ...line, [key]: value } : line)),
    );
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(null);
    try {
      if (!valid) throw new Error('INVALID_ITEMS');
      if (
        await command.execute('purchase.create', {
          branch_id: scope.branchId,
          vendor_id: vendorId,
          reference: f.get('reference'),
          purchase_date: f.get('date'),
          notes: f.get('notes'),
          additional_cost_minor: toMinor(extra || '0', currency),
          items: lines.map((line) => ({
            item_id: line.item.item_id,
            quantity: line.quantity,
            unit_cost_minor: toMinor(line.price, currency),
            discount_minor: toMinor(line.discount || '0', currency),
            tax_minor: toMinor(line.tax || '0', currency),
          })),
        })
      )
        onDone();
    } catch (e) {
      setError(e);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <NoticeBanner tone="info" icon="info">
        {label(
          'تُحفظ مسودة فقط. المخزون يتغير بعد تأكيد الاستلام الفعلي.',
          'Creates a draft only. Stock increases only after actual receiving is confirmed.',
        )}
      </NoticeBanner>

      {!initialVendor && (
        <Field label={label('المورد', 'Supplier')} required>
          <Select
            value={vendorId}
            onChange={(e) => {
              setSelectedVendorId(e.target.value);
              setLines([]);
              setPage(1);
            }}
          >
            {(vendors.data?.rows ?? [])
              .filter((v) => v.active)
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.item_count} {label('أصناف', 'items')})
                </option>
              ))}
          </Select>
        </Field>
      )}

      {initialVendor && (
        <div className="flex items-center gap-2 rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] px-3.5 py-2.5 text-sm font-bold text-[#4B1519]">
          <AppIcon name="vendors" size={16} />
          <span>{initialVendor.name}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={label('رقم فاتورة المورد', 'Vendor invoice reference')}>
          <TextInput name="reference" maxLength={120} placeholder="INV-..." />
        </Field>
        <Field label={label('تاريخ الشراء', 'Purchase date')} required>
          <TextInput
            type="date"
            name="date"
            required
            defaultValue={new Intl.DateTimeFormat('en-CA', {
              timeZone: scope.organization.timezone,
            }).format(new Date())}
          />
        </Field>
      </div>

      {vendorId && (
        <SectionCard
          title={label('أصناف المورد', 'Supplier Items')}
          icon="package"
          bodyClassName="grid gap-3"
        >
          <SearchInput
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            onClear={() => {
              setSearch('');
              setPage(1);
            }}
            placeholder={label(
              'ابحث في أصناف هذا المورد…',
              'Search this vendor’s items…',
            )}
          />

          {items.isPending ? (
            <InventoryLoading />
          ) : items.isError ? (
            <InventoryError error={items.error} retry={() => items.refetch()} />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {items.data.rows.map((item) => {
                  const added = lines.some(
                    (line) => line.item.item_id === item.item_id,
                  );
                  return (
                    <UIButton
                      key={item.item_id}
                      size="xs"
                      tone={added ? 'soft' : 'secondary'}
                      leadingIcon={added ? 'check' : 'plus'}
                      disabled={added || lines.length >= 100}
                      onClick={() =>
                        setLines((old) => [
                          ...old,
                          {
                            item,
                            quantity: '1',
                            price: fromMinor(item.quoted_cost_minor, currency),
                            discount: '0',
                            tax: '0',
                          },
                        ])
                      }
                    >
                      {isArabic && item.name_ar ? item.name_ar : item.name} ·{' '}
                      {item.purchase_label}
                    </UIButton>
                  );
                })}
              </div>
              {!items.data.rows.length && (
                <p className="text-xs text-[#7A6E68]">
                  {label(
                    'لا توجد أصناف مرتبطة بهذا المورد تطابق البحث. اربطي الأصناف من صفحة الموردين أولًا.',
                    'No matching associated items. Associate items from Suppliers first.',
                  )}
                </p>
              )}
              <InventoryPager
                page={page}
                total={items.data.total}
                onPage={setPage}
              />
            </>
          )}
        </SectionCard>
      )}

      {lines.map((line, index) => (
        <div
          className="grid gap-3 rounded-2xl border border-solid border-[#E7DFD8] bg-[#FAF7F4] p-4"
          key={line.item.item_id}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong className="text-sm font-bold text-[#211613]">
                {isArabic && line.item.name_ar
                  ? line.item.name_ar
                  : line.item.name}{' '}
                · {line.item.purchase_label}
              </strong>
              <p className="!mt-0.5 text-xs text-[#7A6E68]">
                {label('كل عبوة تساوي', 'Each pack equals')} 1{' '}
                {line.item.purchase_label} ={' '}
                {formatQuantity(line.item.pack_size, language, 6)}{' '}
                {line.item.unit_id}
                {line.item.unit_id !== line.item.base_unit
                  ? ` (${formatQuantity(line.item.base_factor, language, 6)} ${line.item.base_unit})`
                  : ''}
              </p>
            </div>
            <UIButton
              size="xs"
              tone="quiet"
              leadingIcon="trash"
              className="text-[#B42318]"
              onClick={() =>
                setLines((old) => old.filter((_, i) => i !== index))
              }
            >
              {label('إزالة', 'Remove')}
            </UIButton>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            {(
              [
                ['quantity', 'عدد العبوات', 'Pack quantity'],
                ['price', 'سعر العبوة', 'Pack price'],
                ['discount', 'خصم الصنف', 'Item Discount'],
                ['tax', 'ضريبة الصنف', 'Item Tax'],
              ] as const
            ).map(([key, ar, en]) => (
              <Field
                key={key}
                label={`${label(ar, en)}${key === 'quantity' ? '' : ` (${currency})`}`}
                required={key === 'quantity' || key === 'price'}
                hint={
                  key === 'discount'
                    ? label(
                        'مبلغ الخصم على إجمالي الصنف وليس لكل وحدة أو نسبة مئوية.',
                        'Total discount for this item line, not per package or a percentage.',
                      )
                    : key === 'tax'
                      ? label(
                          'مبلغ الضريبة على إجمالي الصنف وليس لكل وحدة أو نسبة مئوية.',
                          'Total tax for this item line, not per package or a percentage.',
                        )
                      : undefined
                }
              >
                <TextInput
                  type="number"
                  numeric={
                    key === 'quantity'
                      ? {
                          kind: 'quantity',
                          baseUnit: line.item.base_unit,
                          factor: line.item.base_factor,
                        }
                      : {
                          kind: 'money',
                          currency,
                          allowZero: true,
                          fractionalMinor: true,
                        }
                  }
                  required={key === 'quantity' || key === 'price'}
                  value={line[key]}
                  onChange={(e) => update(index, key, e.target.value)}
                />
              </Field>
            ))}
          </div>
          {previews[index] ? (
            <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
              {[
                [
                  label('عدد العبوات', 'Packages'),
                  quantityText(previews[index]!.packages),
                ],
                [
                  label('سعر العبوة', 'Package price'),
                  moneyText(previews[index]!.packagePriceMinor),
                ],
                [
                  label('إجمالي الكمية', 'Total purchased quantity'),
                  `${quantityText(previews[index]!.baseQuantity)} ${line.item.base_unit}`,
                ],
                [
                  label('المجموع قبل الخصم والضريبة', 'Subtotal'),
                  moneyText(previews[index]!.subtotalMinor),
                ],
                [
                  label('خصم الصنف', 'Item Discount'),
                  moneyText(previews[index]!.discountMinor),
                ],
                [
                  label('ضريبة الصنف', 'Item Tax'),
                  moneyText(previews[index]!.taxMinor),
                ],
                [
                  label('إجمالي الصنف', 'Item total'),
                  moneyText(previews[index]!.totalMinor),
                ],
              ].map(([name, value]) => (
                <div className="flex justify-between gap-2" key={name}>
                  <span>{name}</span>
                  <strong>
                    <bdi>{value}</bdi>
                  </strong>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#B42318]">
              {label(
                'تحقق من الكمية والسعر والخصم والضريبة.',
                'Check quantity, price, discount and tax; discount cannot exceed subtotal.',
              )}
            </p>
          )}
        </div>
      ))}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={label(
            'مصاريف إضافية توزّع على الأصناف',
            'Additional costs allocated to items',
          )}
        >
          <TextInput
            name="extra"
            type="number"
            numeric={{
              kind: 'money',
              currency,
              allowZero: true,
              fractionalMinor: true,
            }}
            suffix={currency}
            value={extra}
            onChange={(e) => setExtra(e.target.value)}
          />
        </Field>
        <Field label={label('ملاحظات', 'Notes')}>
          <TextInput name="notes" maxLength={1000} />
        </Field>
      </div>

      <SectionCard
        title={label('ملخص الشراء', 'Purchase summary')}
        bodyClassName="grid gap-2 text-sm"
      >
        {[
          [label('المجموع الفرعي', 'Subtotal'), summary.subtotal],
          [label('إجمالي الخصومات', 'Total discounts'), summary.discounts],
          [label('إجمالي الضرائب', 'Total taxes'), summary.taxes],
          [label('مصاريف إضافية', 'Additional expenses'), extraMinor],
          [
            label('إجمالي الشراء', 'Final purchase total'),
            summary.total + extraMinor,
          ],
        ].map(([name, value]) => (
          <div className="flex justify-between gap-2" key={String(name)}>
            <span>{name}</span>
            <strong>
              <bdi>{valid ? moneyText(value as number) : '—'}</bdi>
            </strong>
          </div>
        ))}
      </SectionCard>
      <InventoryError error={error || command.error} />
      <FormActions
        busy={command.isPending}
        disabled={!valid}
        onCancel={onCancel}
      >
        {label('حفظ مسودة الشراء', 'Save purchase draft')}
      </FormActions>
    </form>
  );
}

export function PurchaseDetails({
  scope,
  id,
  onClose,
}: {
  scope: InventoryScope;
  id: string;
  onClose?: () => void;
}) {
  const { label, isArabic, language } = useInventoryLabels();
  const query = useInventoryRead<Purchase>(scope, 'purchase', 1, '', id);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [returned, setReturned] = useState<ReceiptLine | null>(null);
  const [message, setMessage] = useState('');

  const receipts = useInventoryRead<Page<ReceiptLine>>(
    scope,
    'receipt_items',
    page,
    '',
    id,
  );
  const command = useInventoryCommand(scope);

  async function action(name: string, payload: Record<string, unknown>) {
    setMessage('');
    try {
      if (await command.execute(name, payload)) {
        setQuantities({});
        setMessage(label('تم حفظ العملية.', 'Operation saved.'));
      }
    } catch {
      /* Error shown below. */
    }
  }

  if (query.isPending) return <InventoryLoading />;
  if (query.isError && (!query.data || isStaffAccessDenied(query.error)))
    return <InventoryError error={query.error} retry={() => query.refetch()} />;

  if (returned) {
    return (
      <div className="grid gap-4">
        <UIButton
          tone="quiet"
          size="sm"
          leadingIcon={isArabic ? 'arrowRight' : 'arrowLeft'}
          onClick={() => setReturned(null)}
          className="w-fit"
        >
          {label('رجوع للاستلامات', 'Back to receipts')}
        </UIButton>
        <ReturnForm
          scope={scope}
          receipt={returned}
          purchaseLine={query.data.items.find(
            (line) => line.id === returned.purchase_item_id,
          )}
          onDone={() => setReturned(null)}
        />
      </div>
    );
  }

  const po = query.data;
  const totalOrdered = po.items.reduce(
    (s, l) => s + Number(l.ordered_quantity || 0),
    0,
  );
  const totalReceived = po.items.reduce(
    (s, l) => s + Number(l.received_quantity || 0),
    0,
  );
  const totalRemaining = Math.max(0, totalOrdered - totalReceived);
  const receivePct =
    totalOrdered > 0 ? (totalReceived / totalOrdered) * 100 : 0;

  async function receive(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const items = po.items
      .filter((line) => Number(quantities[line.item_id]) > 0)
      .map((line) => ({
        item_id: line.item_id,
        quantity: quantities[line.item_id],
      }));
    if (items.length) await action('purchase.receive', { id, items });
  }

  const canReceive = ['ordered', 'partially_received'].includes(po.status);
  const currency = scope.organization.currency;
  const stock = (quantity: number, unit: string) =>
    formatInventoryQuantity(quantity, unit, language);
  const money = (value: string | number) =>
    displayMoney(value, currency, language);

  return (
    <div className="grid gap-5">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE9E3] pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h3 className="!m-0 text-lg font-extrabold text-[#4B1519]">
              {label('عملية شراء', 'Purchase')} <bdi>#{po.number}</bdi>
            </h3>
            <StatusBadge tone={statusBadgeTone(po.status)} dot>
              {statusLabel(po.status, isArabic)}
            </StatusBadge>
          </div>
          <p className="!mt-1 text-xs text-[#7A6E68]">
            {label('المورد', 'Vendor')}: {po.vendor_name} ·{' '}
            {label('المرجع', 'Ref')}: {po.reference || '—'} ·{' '}
            {label('الإجمالي', 'Total')}:{' '}
            <strong>
              {displayMoney(
                po.total_minor,
                scope.organization.currency,
                language,
              )}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {po.status === 'draft' && (
            <UIButton
              size="sm"
              tone="primary"
              leadingIcon="check"
              disabled={command.isPending}
              onClick={() => action('purchase.order', { id })}
            >
              {label('تأكيد طلب الشراء', 'Confirm purchase order')}
            </UIButton>
          )}
          {['draft', 'ordered'].includes(po.status) && (
            <UIButton
              size="sm"
              tone="secondary"
              leadingIcon="x"
              disabled={command.isPending}
              onClick={() => action('purchase.cancel', { id })}
            >
              {label('إلغاء أمر الشراء', 'Cancel order')}
            </UIButton>
          )}
          {onClose && (
            <UIButton
              size="icon"
              tone="quiet"
              leadingIcon="x"
              onClick={onClose}
              aria-label={label('إغلاق', 'Close')}
            />
          )}
        </div>
      </div>

      <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {[
          [
            label('الفرع', 'Branch'),
            scope.organization.branches.find(
              (branch) => branch.id === scope.branchId,
            )?.name,
          ],
          [
            label('تاريخ الشراء', 'Purchase date'),
            new Intl.DateTimeFormat(language, {
              dateStyle: 'medium',
              numberingSystem: 'latn',
              timeZone: 'UTC',
            }).format(new Date(po.purchase_date)),
          ],
          [
            label('جهة الاتصال', 'Supplier contact'),
            [po.vendor_contact, po.vendor_phone].filter(Boolean).join(' · '),
          ],
          [label('الموظف', 'Recorded by'), po.recorded_by],
          [label('ملاحظات', 'Notes'), po.notes],
          [
            label('مصاريف إضافية', 'Additional expenses'),
            Number(po.additional_cost_minor) > 0
              ? money(po.additional_cost_minor!)
              : null,
          ],
        ].map(
          ([caption, value]) =>
            value && (
              <div key={caption}>
                <small className="block text-[#7A6E68]">{caption}</small>
                <bdi>{value}</bdi>
              </div>
            ),
        )}
      </div>
      {!canReceive && (
        <DataTable<PurchaseLine>
          rows={po.items}
          columns={[
            {
              key: 'item',
              header: label('الصنف', 'Item'),
              cell: (line) => line.item_name,
            },
            {
              key: 'package',
              header: label('عبوة الشراء', 'Purchase package'),
              cell: (line) => (
                <>
                  {line.purchase_label}
                  <small className="block">
                    <bdi>{stock(Number(line.base_factor), line.base_unit)}</bdi>
                  </small>
                </>
              ),
            },
            {
              key: 'quantity',
              header: label('عدد العبوات', 'Package count'),
              cell: (line) => (
                <bdi>{formatQuantity(line.ordered_quantity, language, 6)}</bdi>
              ),
            },
            {
              key: 'received',
              header: label(
                'إجمالي الكمية المستلمة',
                'Total received quantity',
              ),
              cell: (line) => (
                <bdi>
                  {stock(
                    Number(line.received_quantity) * Number(line.base_factor),
                    line.base_unit,
                  )}
                </bdi>
              ),
            },
            {
              key: 'price',
              header: label('سعر العبوة', 'Package price'),
              cell: (line) => <bdi>{money(line.unit_cost_minor)}</bdi>,
            },
            {
              key: 'total',
              header: label('إجمالي الصنف', 'Item total'),
              cell: (line) => <bdi>{money(line.landed_total_minor)}</bdi>,
            },
          ]}
        />
      )}
      {canReceive && (
        <form
          onSubmit={receive}
          className="grid items-start gap-5 lg:grid-cols-12"
        >
          <div className="lg:col-span-8">
            <DataTable<PurchaseLine>
              rows={po.items}
              columns={[
                {
                  key: 'item',
                  header: label('الصنف', 'Item'),
                  cell: (line) => (
                    <div>
                      <strong className="block text-[#211613]">
                        {line.item_name}
                      </strong>
                      <span className="text-xs text-[#7A6E68]">
                        {displayMoney(
                          line.landed_total_minor,
                          scope.organization.currency,
                          language,
                        )}
                      </span>
                    </div>
                  ),
                },
                {
                  key: 'ordered',
                  header: label('الكمية المطلوبة', 'Ordered'),
                  align: 'center',
                  cell: (line) =>
                    formatQuantity(line.ordered_quantity, language),
                },
                {
                  key: 'received',
                  header: label('الكمية المستلمة', 'Received'),
                  align: 'center',
                  cell: (line) =>
                    formatQuantity(line.received_quantity, language),
                },
                {
                  key: 'now',
                  header: label('الكمية المستلمة الآن', 'Receive Now'),
                  cell: (line) => {
                    const remaining = Number(
                      decimalDifference(
                        line.ordered_quantity,
                        line.received_quantity,
                      ),
                    );
                    if (!canReceive || remaining <= 0) {
                      return (
                        <StatusBadge tone="success" icon="check">
                          {label('مكتمل', 'Complete')}
                        </StatusBadge>
                      );
                    }
                    return (
                      <TextInput
                        type="number"
                        numeric={{
                          kind: 'quantity',
                          baseUnit: line.base_unit,
                          factor: line.base_factor,
                          allowZero: true,
                        }}
                        max={remaining}
                        placeholder="0"
                        className="!h-9 !w-28"
                        value={quantities[line.item_id] || ''}
                        onChange={(e) =>
                          setQuantities((old) => ({
                            ...old,
                            [line.item_id]: e.target.value,
                          }))
                        }
                      />
                    );
                  },
                },
                {
                  key: 'unit',
                  header: label('الوحدة', 'Unit'),
                  cell: (line) => (
                    <span className="text-xs font-medium text-[#6D5F59]">
                      {line.purchase_label}
                    </span>
                  ),
                },
              ]}
            />
            {canReceive && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] px-4 py-3">
                <Checkbox
                  required
                  label={label(
                    'أؤكد أن هذه الكميات وصلت بالفعل وسيتم تحديث المخزون تلقائيًا.',
                    'I confirm these quantities arrived and stock will update automatically.',
                  )}
                />
              </div>
            )}
          </div>

          {/* Summary Card matching المشتريات.png */}
          <SectionCard
            title={label('ملخص الاستلام', 'Receiving Summary')}
            className="lg:col-span-4 bg-[#FAF7F4]"
            bodyClassName="grid gap-4"
          >
            <div className="flex items-center gap-4">
              <ProgressRing percent={receivePct} />
              <dl className="!m-0 grid flex-1 gap-1.5 text-xs">
                <div className="flex justify-between">
                  <dt className="text-[#7A6E68]">
                    {label('إجمالي الأصناف', 'Total items')}
                  </dt>
                  <dd className="!m-0 font-bold">{po.items.length}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#7A6E68]">
                    {label('الكمية المطلوبة', 'Ordered qty')}
                  </dt>
                  <dd className="!m-0 font-bold">
                    {formatQuantity(totalOrdered, language)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#7A6E68]">
                    {label('الكمية المستلمة', 'Received qty')}
                  </dt>
                  <dd className="!m-0 font-bold text-[#1B6E3E]">
                    {formatQuantity(totalReceived, language)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#7A6E68]">
                    {label('المتبقي للاستلام', 'Remaining')}
                  </dt>
                  <dd className="!m-0 font-bold text-[#9A6012]">
                    {formatQuantity(totalRemaining, language)}
                  </dd>
                </div>
              </dl>
            </div>
          </SectionCard>
          {canReceive && (
            <div className="inventory-form-actions flex justify-end lg:col-span-12">
              <UIButton
                type="submit"
                tone="primary"
                leadingIcon="check"
                loading={command.isPending}
                disabled={
                  command.isPending ||
                  !Object.values(quantities).some((v) => Number(v) > 0)
                }
                className="w-full sm:w-auto"
              >
                {label('تأكيد الاستلام', 'Confirm Receiving')}
              </UIButton>
            </div>
          )}
        </form>
      )}

      <InventoryError error={command.error} />
      {message && (
        <NoticeBanner tone="success" icon="checkCircle">
          {message}
        </NoticeBanner>
      )}

      {/* Receipts and Returns */}
      <SectionCard
        title={label('سجل الاستلامات والمرتجعات', 'Receipts & Returns')}
        icon="movements"
        bodyClassName="grid gap-3"
      >
        {receipts.isPending ? (
          <InventoryLoading />
        ) : receipts.isError ? (
          <InventoryError
            error={receipts.error}
            retry={() => receipts.refetch()}
          />
        ) : !receipts.data.rows.length ? (
          <p className="!m-0 text-xs text-[#7A6E68]">
            {label('لم يتم تسجيل استلام بعد.', 'No receipts recorded yet.')}
          </p>
        ) : (
          <>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {receipts.data.rows.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-3"
                >
                  <div className="min-w-0">
                    <strong className="block truncate text-sm text-[#211613]">
                      {row.item_name}
                    </strong>
                    <span className="text-xs text-[#7A6E68]">
                      {formatQuantity(row.quantity, language)}{' '}
                      {row.purchase_label} · {label('المرتجع', 'Returned')}:{' '}
                      {formatQuantity(row.returned_quantity, language)}
                    </span>
                  </div>
                  <UIButton
                    size="xs"
                    tone="secondary"
                    disabled={
                      Number(row.quantity) <= Number(row.returned_quantity)
                    }
                    onClick={() => setReturned(row)}
                  >
                    {label('مرتجع', 'Return')}
                  </UIButton>
                </div>
              ))}
            </div>
            <InventoryPager
              page={page}
              total={receipts.data.total}
              onPage={setPage}
            />
          </>
        )}
      </SectionCard>
    </div>
  );
}

function ReturnForm({
  scope,
  receipt,
  purchaseLine,
  onDone,
}: {
  scope: InventoryScope;
  receipt: ReceiptLine;
  purchaseLine?: PurchaseLine;
  onDone: () => void;
}) {
  const { label } = useInventoryLabels();
  const command = useInventoryCommand(scope);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      if (
        await command.execute('purchase.return', {
          receipt_item_id: receipt.id,
          quantity: f.get('quantity'),
          reason: f.get('reason'),
        })
      )
        onDone();
    } catch {
      /* Error shown below. */
    }
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <strong className="text-base text-[#4B1519]">{receipt.item_name}</strong>
      <Field
        label={`${label('الكمية المرتجعة', 'Returned quantity')} (${receipt.purchase_label})`}
        required
      >
        <TextInput
          name="quantity"
          type="number"
          numeric={{
            kind: 'quantity',
            baseUnit: purchaseLine?.base_unit,
            factor: purchaseLine?.base_factor,
          }}
          max={decimalDifference(receipt.quantity, receipt.returned_quantity)}
          required
        />
      </Field>
      <Field label={label('سبب المرتجع', 'Return reason')} required>
        <TextInput name="reason" required maxLength={500} />
      </Field>
      <Checkbox
        required
        label={label(
          'تم تسليم المرتجع للمورد وسيُخصم من المخزون.',
          'The return was handed to the vendor and will leave stock.',
        )}
      />
      <InventoryError error={command.error} />
      <FormActions busy={command.isPending}>
        {label('تأكيد المرتجع', 'Confirm return')}
      </FormActions>
    </form>
  );
}
