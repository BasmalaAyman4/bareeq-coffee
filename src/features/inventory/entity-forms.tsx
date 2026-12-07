import { useState, type FormEvent } from 'react';
import { Field } from '@/components/ui/field';
import { TextInput } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { TextArea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { SearchInput } from '@/components/ui/search-input';
import { UIButton } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { SectionCard } from '@/components/ui/section-card';
import { NoticeBanner } from '@/components/ui/feedback';
import { AppIcon } from '@/components/ui/icon';
import {
  useDebouncedSearch,
  useInventoryCommand,
  useInventoryRead,
} from './hooks';
import { fromMinor, toMinor } from './format';
import {
  FormActions,
  InventoryError,
  InventoryLoading,
  InventoryPager,
  useInventoryLabels,
} from './ui';
import type {
  InventoryItem,
  InventoryScope,
  Page,
  Vendor,
  VendorItem,
} from './types';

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
  const { label } = useInventoryLabels();
  const command = useInventoryCommand(scope);
  const [active, setActive] = useState(item?.active ?? true);
  const [baseUnit, setBaseUnit] = useState(item?.base_unit || 'g');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      if (
        await command.execute('item.save', {
          ...(item ? { id: item.id, version: item.version } : {}),
          name: f.get('name'),
          name_ar: f.get('name_ar'),
          sku: f.get('sku'),
          category: f.get('category'),
          base_unit: item?.base_unit || baseUnit,
          minimum_quantity: f.get('minimum'),
          ...(item ? { active } : {}),
        })
      )
        onDone();
    } catch {
      /* Error displayed by mutation state. */
    }
  }

  const formContent = (
    <form className="grid gap-5" onSubmit={submit}>
      <div className={fullPage ? 'grid items-start gap-5 lg:grid-cols-12' : 'grid gap-4'}>
        <div className={fullPage ? 'grid gap-5 lg:col-span-8' : 'grid gap-4'}>
          <SectionCard
            title={label('البيانات الأساسية', 'Basic Information')}
            icon="package"
            bodyClassName="grid gap-4 sm:grid-cols-2"
          >
            <Field label={label('اسم الصنف (بالإنجليزية)', 'Item Name (English)')} labelIcon="package" required>
              <TextInput
                name="name"
                required
                maxLength={120}
                placeholder="e.g. Coffee Beans"
                defaultValue={item?.name}
              />
            </Field>
            <Field label={label('اسم الصنف (بالعربية)', 'Item Name (Arabic)')} dir="rtl">
              <TextInput
                name="name_ar"
                maxLength={120}
                placeholder="مثال: بن إسبريسو"
                defaultValue={item?.name_ar}
              />
            </Field>
            <Field label={label('كود الصنف (SKU)', 'SKU / Item Code')} labelIcon="tag" required>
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
                placeholder={label('مثال: مواد خام / تغليف', 'e.g. Ingredients / Packaging')}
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
                onChange={(e) => setBaseUnit(e.target.value)}
                disabled={!!item}
              >
                <option value="g">{label('جرام (g)', 'Gram (g)')}</option>
                <option value="ml">{label('ملليلتر (ml)', 'Milliliter (ml)')}</option>
                <option value="piece">{label('قطعة (piece)', 'Piece (piece)')}</option>
              </Select>
            </Field>
            <Field
              label={label('حد إعادة الطلب (الحد الأدنى)', 'Minimum Stock Threshold')}
              labelIcon="alertTriangle"
              required
            >
              <TextInput
                name="minimum"
                type="number"
                numeric={{ kind: 'quantity', unit: baseUnit, allowZero: true }}
                max="999999999"
                required
                suffix={item?.base_unit || baseUnit}
                defaultValue={item?.minimum_quantity ?? 0}
              />
            </Field>
            {item && (
              <div className="sm:col-span-2 rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-3.5">
                <Switch
                  checked={active}
                  onCheckedChange={setActive}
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

        {fullPage && (
          <div className="grid gap-4 lg:col-span-4">
            <SectionCard
              title={label('معلومات مهمة', 'Helpful Tips')}
              icon="info"
              iconTone="neutral"
            >
              <ul className="!m-0 grid gap-2.5 ps-4 text-xs leading-relaxed text-[#6D5F59]">
                <li>
                  {label(
                    'اكتبي اسمًا واضحًا للخامة (مثال: بن إسبريسو أو حليب كامل الدسم).',
                    'Use a clear item name (e.g. Espresso Beans or Whole Milk).',
                  )}
                </li>
                <li>
                  {label(
                    'اختاري وحدة القياس الأساسية بدقة لأن كل الحركات والوصفات تعتمد عليها.',
                    'Choose the base unit carefully; all movements and recipes use it.',
                  )}
                </li>
                <li>
                  {label(
                    'بعد الحفظ يمكنك تسجيل الرصيد الافتتاحي أو ربط الموردين ووحدات الشراء.',
                    'After saving, record opening stock or associate vendors and purchase packs.',
                  )}
                </li>
              </ul>
            </SectionCard>
          </div>
        )}
      </div>

      <InventoryError error={command.error} />
      <FormActions
        busy={command.isPending}
        onCancel={onCancel}
      >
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
            ? `${label('تعديل الصنف', 'Edit Item')}: ${item.name}`
            : label('إضافة صنف مخزون جديد', 'Add Inventory Item')
        }
        subtitle={label(
          'أضف خامة أو مادة تغليف وحدد وحدة القياس الأساسية وحد إعادة الطلب',
          'Add a new ingredient or supply and configure its base unit and minimum threshold',
        )}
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
  const command = useInventoryCommand(scope);
  const [active, setActive] = useState(vendor?.active ?? true);
  const [notes, setNotes] = useState(vendor?.notes ?? '');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const fields = Object.fromEntries(f.entries());
    try {
      if (
        await command.execute('vendor.save', {
          ...fields,
          notes,
          ...(vendor
            ? {
                id: vendor.id,
                version: vendor.version,
                active,
              }
            : {}),
        })
      )
        onDone();
    } catch {
      /* Display mutation error. */
    }
  }

  const formBody = (
    <form className="grid gap-5" onSubmit={submit}>
      <div className={fullPage ? 'grid items-start gap-5 lg:grid-cols-12' : 'grid gap-4'}>
        <SectionCard
          title={label('بيانات المورد', 'Supplier Information')}
          icon="vendors"
          className={fullPage ? 'lg:col-span-8' : undefined}
          bodyClassName="grid gap-4 sm:grid-cols-2"
        >
          <Field label={label('اسم المورد', 'Supplier Name')} required>
            <TextInput
              name="name"
              leadingIcon="store"
              required
              maxLength={120}
              placeholder={label('مثال: شركة النور للتوريدات', 'e.g. Coffee Source Co.')}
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
              placeholder={label('العنوان بالكامل للمورد', 'Full supplier address')}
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

        {fullPage && (
          <div className="grid gap-4 lg:col-span-4">
            <NoticeBanner
              tone="brand"
              icon="info"
              title={label('نصيحة', 'Tip')}
            >
              {label(
                'بعد حفظ المورد، يمكنك ربط أصناف المخزون وأسعار العبوات الخاصة به من صفحة الموردين أو تفاصيل المورد.',
                'After saving this supplier, you can link supplied inventory items and pack pricing directly from the Suppliers list.',
              )}
            </NoticeBanner>
          </div>
        )}
      </div>

      <InventoryError error={command.error} />
      <FormActions
        busy={command.isPending}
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


export function VendorAssociation({
  scope,
  vendor,
  onDone,
}: {
  scope: InventoryScope;
  vendor: Vendor;
  onDone: () => void;
}) {
  const { label, isArabic } = useInventoryLabels();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [item, setItem] = useState<InventoryItem | null>(null);

  const items = useInventoryRead<Page<InventoryItem>>(
    scope,
    'items',
    page,
    useDebouncedSearch(search),
    null,
    'active',
  );

  if (item) {
    return (
      <AssociationForm
        scope={scope}
        vendor={vendor}
        item={item}
        onBack={() => setItem(null)}
        onDone={onDone}
      />
    );
  }

  return (
    <div className="grid gap-4">
      <NoticeBanner tone="info" icon="vendors">
        {label(
          'اختاري صنف المخزون لربطه بالمورد وتحديد وحدة الشراء وسعر العبوة:',
          'Select an inventory item to link with this supplier and configure pack pricing:',
        )}{' '}
        <strong>{vendor.name}</strong>
      </NoticeBanner>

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
        placeholder={label('ابحثي عن صنف بالاسم أو الكود…', 'Search item by name or SKU…')}
      />

      {items.isPending ? (
        <InventoryLoading />
      ) : items.isError ? (
        <InventoryError error={items.error} retry={() => items.refetch()} />
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {items.data.rows.map((i) => (
              <UIButton
                tone="secondary"
                key={i.id}
                onClick={() => setItem(i)}
                className="h-auto justify-between rounded-xl px-3.5 py-2.5 text-start"
              >
                <span className="min-w-0 truncate">
                  <strong className="block truncate text-xs text-[#211613]">
                    {isArabic && i.name_ar ? i.name_ar : i.name}
                  </strong>
                  <span className="text-[11px] text-[#7A6E68]">
                    {i.sku} · {i.base_unit}
                  </span>
                </span>
                <AppIcon name="plus" size={15} className="text-[#741F28]" />
              </UIButton>
            ))}
          </div>
          {!items.data.rows.length && (
            <p className="py-4 text-center text-xs text-[#7A6E68]">
              {label('لا توجد أصناف مطابقة.', 'No matching items.')}
            </p>
          )}
          <InventoryPager
            page={page}
            total={items.data.total}
            onPage={setPage}
          />
        </>
      )}
    </div>
  );
}

function AssociationForm({
  scope,
  vendor,
  item,
  onBack,
  onDone,
}: {
  scope: InventoryScope;
  vendor: Vendor;
  item: InventoryItem;
  onBack: () => void;
  onDone: () => void;
}) {
  const { label, isArabic } = useInventoryLabels();
  const command = useInventoryCommand(scope);
  const [error, setError] = useState<unknown>(null);
  const current = useInventoryRead<Page<VendorItem>>(
    scope,
    'vendor_items',
    1,
    '',
    vendor.id,
    item.id,
  );
  const link = current.data?.rows.find((row) => row.item_id === item.id);
  const [preferred, setPreferred] = useState(false);

  if (current.isPending) return <InventoryLoading />;
  if (current.isError)
    return (
      <InventoryError error={current.error} retry={() => current.refetch()} />
    );

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(null);
    try {
      if (
        await command.execute('vendor_item.save', {
          vendor_id: vendor.id,
          item_id: item.id,
          ...(link ? { version: link.version } : {}),
          purchase_label: f.get('label'),
          unit_id: f.get('unit'),
          pack_size: f.get('pack'),
          quoted_cost_minor: toMinor(
            String(f.get('price')),
            scope.organization.currency,
          ),
          preferred,
        })
      )
        onDone();
    } catch (e) {
      setError(e);
    }
  }

  const units =
    item.base_unit === 'g'
      ? ['g', 'kg']
      : item.base_unit === 'ml'
        ? ['ml', 'l']
        : ['piece'];

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <div className="flex items-center justify-between gap-2 rounded-xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-3">
        <div className="text-sm font-bold text-[#4B1519]">
          {vendor.name} · {isArabic && item.name_ar ? item.name_ar : item.name}
        </div>
        <UIButton size="xs" tone="quiet" onClick={onBack}>
          {label('تغيير الصنف', 'Change item')}
        </UIButton>
      </div>

      <Field
        label={label(
          'اسم عبوة الشراء (مثل: كرتونة / كيس)',
          'Purchase pack name (e.g. carton / bag)',
        )}
        required
      >
        <TextInput
          name="label"
          required
          maxLength={60}
          defaultValue={link?.purchase_label}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={label('الوحدة داخل العبوة', 'Unit inside the pack')} required>
          <Select name="unit" defaultValue={link?.unit_id || units[0]}>
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={label('عدد الوحدات في العبوة', 'Units per pack')}
          required
          hint={label(
            'مثال: كرتونة أكواب = 500 قطعة؛ كيس بن = 1 كجم.',
            'Example: cup carton = 500 pieces; bean bag = 1 kg.',
          )}
        >
          <TextInput
            name="pack"
            type="number"
            numeric={{ kind: 'quantity', unit: item.base_unit }}
            max="999999"
            required
            defaultValue={link?.pack_size ?? 1}
          />
        </Field>
      </div>

      <Field label={label('سعر العبوة', 'Pack price')} required>
        <TextInput
          name="price"
          type="number"
          numeric={{ kind: 'money', currency: scope.organization.currency, allowZero: true, fractionalMinor: true }}
          suffix={scope.organization.currency}
          required
          defaultValue={
            link
              ? fromMinor(link.quoted_cost_minor, scope.organization.currency)
              : ''
          }
        />
      </Field>

      <Checkbox
        checked={preferred}
        onChange={(e) => setPreferred(e.target.checked)}
        label={label('المورد المفضل لهذا الصنف', 'Preferred vendor for this item')}
      />

      <InventoryError error={error || command.error} />
      <FormActions busy={command.isPending} />
    </form>
  );
}
