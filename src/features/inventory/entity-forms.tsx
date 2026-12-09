import { useState, type FormEvent } from 'react';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { TextArea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { PageHeader } from '@/components/ui/page-header';
import { SectionCard } from '@/components/ui/section-card';
import { useInventoryCommand } from './hooks';
import { SupplierPackages, useSupplierPackages } from './supplier-packages';
import {
  displayMoney,
  formatInventoryQuantity,
  compatibleCountUnits,
  unitLabel,
  unitScale,
  shiftDecimal,
} from './format';
import {
  OpeningStockFields,
  openingStockPayload,
} from './opening-stock-fields';
import { FormActions, InventoryError, useInventoryLabels } from './ui';
import type { InventoryItem, InventoryScope, Vendor } from './types';

export function ItemForm({
  scope,
  item,
  onDone,
  onCancel,
  fullPage = false,
}: {
  scope: InventoryScope;
  item?: InventoryItem;
  onDone: () => void;
  onCancel?: () => void;
  fullPage?: boolean;
}) {
  const { label, language, isArabic } = useInventoryLabels();
  const command = useInventoryCommand(scope);
  const createWithOpening = useInventoryCommand(
    scope,
    'inventory_create_with_opening',
  );
  const [active, setActive] = useState(item?.active ?? true);
  const [baseUnit, setBaseUnit] = useState(item?.base_unit || 'g');
  const [minimumUnit, setMinimumUnit] = useState(
    compatibleCountUnits(baseUnit).at(-1)!,
  );
  const minimumScale = unitScale(minimumUnit);
  const [minimum, setMinimum] = useState(
    shiftDecimal(String(item?.minimum_quantity ?? 0), -minimumScale),
  );
  const [hasOpening, setHasOpening] = useState(false);
  const openingEligible =
    !item ||
    (active &&
      item.has_inventory_history === false &&
      Number(item.quantity) === 0 &&
      Number(item.value_minor) === 0);
  const showOpening = openingEligible && hasOpening;
  const busy = command.isPending || createWithOpening.isPending;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    try {
      const metadata = {
        ...(item ? { id: item.id, version: item.version } : {}),
        name: f.get('name'),
        name_ar: f.get('name_ar'),
        sku: f.get('sku'),
        category: f.get('category'),
        base_unit: item?.base_unit || baseUnit,
        minimum_quantity: shiftDecimal(minimum, minimumScale),
        ...(item ? { active } : {}),
      };
      const saved = showOpening
        ? await createWithOpening.execute(
            item ? 'item.edit_with_opening' : 'item.create_with_opening',
            {
              ...metadata,
              branch_id: scope.branchId,
              opening: openingStockPayload(f, scope.organization.currency),
            },
          )
        : await command.execute('item.save', metadata);
      if (saved) onDone();
    } catch {
      /* Error displayed by mutation state. */
    }
  }

  const formContent = (
    <form className="grid gap-5" onSubmit={submit}>
      <div
        className={
          showOpening
            ? 'grid items-start gap-5 lg:grid-cols-2'
            : item
              ? 'grid gap-4'
              : 'grid max-w-4xl gap-4'
        }
      >
        <div className="grid gap-4">
          <SectionCard
            title={label('البيانات الأساسية', 'Basic Information')}
            icon="package"
            bodyClassName="grid gap-4 sm:grid-cols-2"
          >
            <Field
              label={label('اسم الصنف (بالإنجليزية)', 'Item Name (English)')}
              labelIcon="package"
              required
            >
              <TextInput
                name="name"
                required
                maxLength={120}
                placeholder="e.g. Coffee Beans"
                defaultValue={item?.name}
              />
            </Field>
            <Field
              label={label('اسم الصنف (بالعربية)', 'Item Name (Arabic)')}
              dir="rtl"
            >
              <TextInput
                name="name_ar"
                maxLength={120}
                placeholder="مثال: بن إسبريسو"
                defaultValue={item?.name_ar}
              />
            </Field>
            <Field
              label={label('كود الصنف (SKU)', 'SKU / Item Code')}
              labelIcon="tag"
              required
            >
              <TextInput
                name="sku"
                required
                dir="ltr"
                maxLength={64}
                placeholder="SKU-COF-001"
                defaultValue={item?.sku}
              />
            </Field>
            <Field label={label('الفئة', 'Category')} labelIcon="coffee">
              <TextInput
                name="category"
                maxLength={80}
                placeholder={label(
                  'مثال: مواد خام / تغليف',
                  'e.g. Ingredients / Packaging',
                )}
                defaultValue={item?.category}
              />
            </Field>
            <Field
              label={label('وحدة القياس الأساسية', 'Base Stock Unit')}
              labelIcon="scale"
              required
              hint={label(
                'الكميات والحركات تُحفظ بهذه الوحدة. لا يمكن تغييرها بعد إنشاء الصنف.',
                'Balances and movements use this unit. It cannot change after creation.',
              )}
            >
              <Select
                name="unit"
                value={item?.base_unit || baseUnit}
                onChange={(e) => {
                  const next = e.target.value;
                  setBaseUnit(next);
                  setMinimumUnit(compatibleCountUnits(next).at(-1)!);
                  setMinimum('0');
                }}
                disabled={!!item}
              >
                <option value="g">{label('جرام (g)', 'Gram (g)')}</option>
                <option value="ml">
                  {label('ملليلتر (ml)', 'Milliliter (ml)')}
                </option>
                <option value="piece">
                  {label('قطعة (piece)', 'Piece (piece)')}
                </option>
              </Select>
            </Field>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
              <Field
                label={label(
                  'حد إعادة الطلب (الحد الأدنى)',
                  'Minimum Stock Threshold',
                )}
                labelIcon="alertTriangle"
                required
              >
                <TextInput
                  name="minimum"
                  type="number"
                  numeric={{
                    kind: 'quantity',
                    unit: minimumUnit,
                    baseUnit,
                    factor: 10 ** minimumScale,
                    inputPrecision: 6 + minimumScale,
                    allowZero: true,
                  }}
                  max={shiftDecimal(
                    baseUnit === 'piece' ? '999999999' : '999999999.999999',
                    -minimumScale,
                  )}
                  required
                  value={minimum}
                  onChange={(e) => setMinimum(e.target.value)}
                />
              </Field>
              <Select
                wrapperClassName="mt-5"
                name="minimum_unit"
                aria-label={label('وحدة حد إعادة الطلب', 'Reorder level unit')}
                value={minimumUnit}
                onChange={(e) => {
                  const next = e.target.value;
                  if (minimum) {
                    try {
                      setMinimum(
                        shiftDecimal(minimum, minimumScale - unitScale(next)),
                      );
                    } catch {
                      return;
                    }
                  }
                  setMinimumUnit(next);
                }}
              >
                {compatibleCountUnits(baseUnit).map((unit) => (
                  <option key={unit} value={unit}>
                    {unitLabel(unit, isArabic)}
                  </option>
                ))}
              </Select>
            </div>
            {openingEligible && (
              <Checkbox
                className="sm:col-span-2"
                checked={hasOpening}
                disabled={busy}
                onChange={(e) => setHasOpening(e.target.checked)}
                label={label(
                  'هل يوجد من هذا الصنف كمية في المخزون حاليًا؟',
                  'Do you currently have this item in stock?',
                )}
              />
            )}
            {item && (
              <div className="sm:col-span-2 rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-3.5">
                <Switch
                  checked={active}
                  onCheckedChange={(next) => {
                    setActive(next);
                    if (!next) setHasOpening(false);
                  }}
                  label={label('الصنف نشط', 'Item is active')}
                  description={label(
                    'إيقاف الصنف يمنع إضافته لمشتريات أو وصفات جديدة',
                    'Inactive items cannot be added to new purchases or recipes',
                  )}
                />
              </div>
            )}
          </SectionCard>
        </div>

        {item && !openingEligible && (
          <SectionCard
            title={label('المخزون الحالي', 'Current inventory')}
            icon="scale"
            bodyClassName="flex flex-wrap gap-x-6 gap-y-2 text-sm"
          >
            <span>
              {label('الفرع', 'Branch')}{' '}
              <strong>
                {
                  scope.organization.branches.find(
                    (branch) => branch.id === scope.branchId,
                  )?.name
                }
              </strong>
            </span>
            <span>
              {label('الرصيد', 'On hand')}{' '}
              <strong>
                <bdi>
                  {formatInventoryQuantity(item.quantity, baseUnit, language)}
                </bdi>
              </strong>
            </span>
            <span>
              {label('المتاح', 'Available')}{' '}
              <strong>
                <bdi>
                  {formatInventoryQuantity(
                    item.available_quantity,
                    baseUnit,
                    language,
                  )}
                </bdi>
              </strong>
            </span>
            <span>
              {label('القيمة', 'Value')}{' '}
              <strong>
                <bdi>
                  {displayMoney(
                    item.value_minor,
                    scope.organization.currency,
                    language,
                  )}
                </bdi>
              </strong>
            </span>
          </SectionCard>
        )}
        {showOpening && (
          <OpeningStockFields
            key={baseUnit}
            scope={scope}
            baseUnit={baseUnit}
          />
        )}
      </div>

      <InventoryError
        error={showOpening ? createWithOpening.error : command.error}
      />
      <FormActions busy={busy} onCancel={onCancel}>
        {label('حفظ الصنف', 'Save Item')}
      </FormActions>
    </form>
  );

  if (!fullPage) return formContent;

  return (
    <section className="grid gap-5">
      <PageHeader
        icon="inventory"
        backAction={onCancel}
        breadcrumbs={[
          { label: label('المخزون', 'Inventory'), onClick: onCancel },
          { label: label('أصناف المخزون', 'Stock Items'), onClick: onCancel },
          {
            label: item
              ? label('تعديل صنف', 'Edit Item')
              : label('إضافة صنف جديد', 'Add Inventory Item'),
          },
        ]}
        title={
          item
            ? `${label('تعديل الصنف', 'Edit Item')}: ${isArabic && item.name_ar ? item.name_ar : item.name}`
            : label('إضافة صنف مخزون جديد', 'Add Inventory Item')
        }
        subtitle={
          item
            ? label(
                'عدّل بيانات الصنف وراجع مخزونه في الفرع المحدد.',
                'Update item details and review stock for the selected branch.',
              )
            : label(
                'أضف خامة أو مادة تغليف وحدد وحدة القياس الأساسية وحد إعادة الطلب',
                'Add a new ingredient or supply and configure its base unit and minimum threshold',
              )
        }
      />
      {formContent}
    </section>
  );
}

export function VendorForm({
  scope,
  vendor,
  onDone,
  onCancel,
  fullPage = false,
}: {
  scope: InventoryScope;
  vendor?: Vendor;
  onDone: () => void;
  onCancel?: () => void;
  fullPage?: boolean;
}) {
  const { label } = useInventoryLabels();
  const command = useInventoryCommand(scope, 'supplier_save');
  const packages = useSupplierPackages(scope, vendor?.id);
  const [active, setActive] = useState(vendor?.active ?? true);
  const [notes, setNotes] = useState(vendor?.notes ?? '');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (
      command.isPending ||
      packages.loading ||
      packages.error ||
      packages.editor
    )
      return;
    const f = new FormData(e.currentTarget);
    const fields = Object.fromEntries(f.entries());
    try {
      if (
        await command.execute('supplier.save', {
          branch_id: scope.branchId,
          packages: packages.changes(),
          supplier: {
            ...fields,
            notes,
            ...(vendor
              ? {
                  id: vendor.id,
                  version: vendor.version,
                  active,
                }
              : {}),
          },
        })
      )
        onDone();
    } catch {
      /* Display mutation error. */
    }
  }

  const formBody = (
    <form className="grid gap-5" onSubmit={submit}>
      <div
        className={
          fullPage ? 'grid items-start gap-5 lg:grid-cols-2' : 'grid gap-4'
        }
      >
        <SectionCard
          title={label('بيانات المورد', 'Supplier Information')}
          icon="vendors"
          bodyClassName="grid gap-4 sm:grid-cols-2"
        >
          <Field label={label('اسم المورد', 'Supplier Name')} required>
            <TextInput
              name="name"
              leadingIcon="store"
              required
              maxLength={120}
              placeholder={label(
                'مثال: شركة النور للتوريدات',
                'e.g. Coffee Source Co.',
              )}
              defaultValue={vendor?.name}
            />
          </Field>
          <Field label={label('شخص التواصل', 'Contact Person')}>
            <TextInput
              name="contact"
              leadingIcon="user"
              maxLength={120}
              placeholder={label('مثال: أحمد محمود', 'e.g. Ahmed Hassan')}
              defaultValue={vendor?.contact}
            />
          </Field>
          <Field label={label('رقم الهاتف', 'Phone Number')}>
            <TextInput
              name="phone"
              leadingIcon="phone"
              dir="ltr"
              maxLength={40}
              placeholder="+20 10 1234 5678"
              defaultValue={vendor?.phone}
            />
          </Field>
          <Field label={label('البريد الإلكتروني', 'Email')}>
            <TextInput
              name="email"
              type="email"
              leadingIcon="mail"
              dir="ltr"
              maxLength={254}
              placeholder="supplier@company.com"
              defaultValue={vendor?.email}
            />
          </Field>
          <Field className="sm:col-span-2" label={label('العنوان', 'Address')}>
            <TextInput
              name="address"
              leadingIcon="mapPin"
              maxLength={500}
              placeholder={label(
                'العنوان بالكامل للمورد',
                'Full supplier address',
              )}
              defaultValue={vendor?.address}
            />
          </Field>
          <Field label={label('شروط الدفع', 'Payment Terms')}>
            <TextInput
              name="payment_terms"
              leadingIcon="creditCard"
              maxLength={300}
              placeholder={label('مثال: صافي 30 يومًا', 'e.g. Net 30 Days')}
              defaultValue={vendor?.payment_terms}
            />
          </Field>
          {vendor ? (
            <div className="flex items-end">
              <div className="w-full rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] px-3.5 py-2.5">
                <Switch
                  checked={active}
                  onCheckedChange={setActive}
                  disabled={!!packages.editor || command.isPending}
                  label={label('حالة المورد', 'Supplier Status')}
                />
              </div>
            </div>
          ) : (
            <div />
          )}
          <Field className="sm:col-span-2" label={label('ملاحظات', 'Notes')}>
            <TextArea
              leadingIcon="fileText"
              maxLength={500}
              showCount
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={label(
                'أي ملاحظات إضافية عن التوريد أو المواعيد…',
                'Notes on lead times, quality, or delivery schedules…',
              )}
            />
          </Field>
        </SectionCard>

        <SupplierPackages
          scope={scope}
          state={packages}
          active={active}
          busy={command.isPending}
        />
      </div>

      <InventoryError error={command.error} />
      <FormActions
        busy={command.isPending}
        disabled={packages.loading || !!packages.error || !!packages.editor}
        onCancel={onCancel}
      >
        {label('حفظ المورد', 'Save Supplier')}
      </FormActions>
    </form>
  );

  if (!fullPage) return formBody;

  return (
    <section className="grid gap-5">
      <PageHeader
        icon="vendors"
        backAction={onCancel}
        breadcrumbs={[
          { label: label('الموردون', 'Suppliers'), onClick: onCancel },
          {
            label: vendor
              ? label('تعديل مورد', 'Edit Supplier')
              : label('إضافة مورد', 'Add Supplier'),
          },
        ]}
        title={
          vendor
            ? `${label('تعديل المورد', 'Edit Supplier')}: ${vendor.name}`
            : label('إضافة مورد جديد', 'Add Supplier')
        }
        subtitle={label(
          'أضف بيانات المورد وشروط التوريد والدفع',
          'Add a new supplier and configure their contact and payment terms',
        )}
      />
      {formBody}
    </section>
  );
}
