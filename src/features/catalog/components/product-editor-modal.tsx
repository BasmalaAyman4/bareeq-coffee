import { useCopy, useI18n } from '@/i18n/i18n-provider';
import { UIButton } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { ImageUpload } from '@/components/ui/image-upload';
import { TextInput } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { TextArea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { PageHeader } from '@/components/ui/page-header';
import { SectionCard } from '@/components/ui/section-card';
import { AppImage } from '@/components/ui/app-image';
import { StatusBadge } from '@/components/ui/status-badge';
import { ErrorBanner } from '@/components/ui/feedback';
import { useMoney } from '@/i18n/use-money';
import site from '@/data/site.json';
import { currencyDigits } from '@/lib/number-format';
import { validateNumericValue } from '@/lib/numeric-input';
import type { Controller } from '@/features/catalog/hooks/use-menu-editor';
import { ProductRecipe } from './product-recipe';

export function ProductEditorModal({
  menu,
  edit,
  setEdit,
  error,
  setError,
  busy,
  uploading,
  imageFile,
  setImageFile,
  save,
  uploadImage,
  scope,
  recipe,
  recipeLoading,
  recipeError,
  saveBlocked,
  setRecipeBranch,
  recipeBranchLocked,
  updateRecipe,
  setIngredientEditing,
  target,
  targetKey,
  setRecipeTarget,
  ingredientEditing,
}: Controller) {
  const tr = useCopy();
  const money = useMoney();
  const { isArabic } = useI18n();
  const label = (ar: string, en: string) => (isArabic ? ar : en);

  if (!edit) return null;

  const product = menu.data?.products.find((p) => p.id === edit.id);
  const isEditing = !!product;
  const variant = product?.variants.find((row) => row.id === target.variant_id);
  const closeEditor = () => {
    if (!busy && !uploading) {
      setImageFile(null);
      setIngredientEditing(false);
      setEdit(null);
    }
  };

  const previewName =
    (isArabic ? edit.name_ar : edit.name) ||
    edit.name ||
    edit.name_ar ||
    label('منتج جديد', 'New Product');
  const previewPrice =
    edit.price_minor === null || edit.price_minor === undefined
      ? money(0)
      : money(edit.price_minor);

  return (
    <section className="grid gap-5">
      <PageHeader
        icon="coffee"
        backAction={closeEditor}
        breadcrumbs={[
          {
            label: label('إدارة القائمة', 'Menu Management'),
            onClick: closeEditor,
          },
          { label: label('المنتجات', 'Products'), onClick: closeEditor },
          {
            label: isEditing
              ? label('تعديل منتج', 'Edit Product')
              : label('إضافة منتج', 'Add Product'),
          },
        ]}
        title={
          isEditing
            ? `${label('تعديل المنتج', 'Edit Product')}: ${edit.name || ''}`
            : label('إضافة منتج جديد', 'Add New Product')
        }
        subtitle={label(
          'أضف منتجًا جديدًا لقائمة الكافيه والموقع الإلكتروني',
          'Create or update a product for your menu',
        )}
      />

      {error && <ErrorBanner message={tr(error)} />}
      {!scope && !recipeLoading && (
        <ErrorBanner
          message={label(
            'لا يوجد فرع مخزون متاح لحفظ المنتج والوصفة.',
            'An accessible inventory branch is required to save this product and its recipe.',
          )}
        />
      )}

      <form
        id="product-editor"
        className="grid items-start gap-5 lg:grid-cols-12"
        onSubmit={(event) => {
          event.preventDefault();
          void save(edit);
        }}
      >
        {/* Left/Main Column: Product Details */}
        <SectionCard
          title={label('بيانات المنتج', 'Product Details')}
          icon="fileText"
          className="lg:col-span-7"
          bodyClassName="grid gap-4 sm:grid-cols-2"
        >
          <Field
            label={label('اسم المنتج (بالإنجليزية)', 'Product Name (English)')}
            required
          >
            <TextInput
              required
              placeholder="e.g. Iced Latte"
              value={edit.name ?? ''}
              onChange={(event) =>
                setEdit({ ...edit, name: event.target.value })
              }
            />
          </Field>

          <Field
            label={label('اسم المنتج (بالعربية)', 'Product Name (Arabic)')}
            dir="rtl"
          >
            <TextInput
              placeholder="مثال: لاتيه مثلج"
              value={edit.name_ar ?? ''}
              onChange={(event) =>
                setEdit({ ...edit, name_ar: event.target.value })
              }
            />
          </Field>

          <Field
            label={label('رابط المنتج (Slug)', 'Website Link Name (Slug)')}
            required
            hint={label(
              'أحرف إنجليزية صغيرة وأرقام وشرطة فقط.',
              'Lowercase letters, numbers, and hyphens only.',
            )}
          >
            <TextInput
              required
              dir="ltr"
              placeholder="iced-latte"
              value={edit.slug ?? ''}
              onChange={(event) =>
                setEdit({
                  ...edit,
                  slug: event.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9-]/g, '-'),
                })
              }
            />
          </Field>

          <Field label={label('الفئة', 'Category')} required>
            <Select
              value={edit.category_id}
              onChange={(event) =>
                setEdit({ ...edit, category_id: event.target.value })
              }
            >
              {menu.data?.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {isArabic && category.name_ar
                    ? category.name_ar
                    : category.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            className="sm:col-span-2"
            label={label('الوصف (بالإنجليزية)', 'Description (English)')}
          >
            <TextArea
              maxLength={200}
              showCount
              placeholder="A short description of the product..."
              value={edit.description ?? ''}
              onChange={(event) =>
                setEdit({ ...edit, description: event.target.value })
              }
            />
          </Field>

          <Field
            className="sm:col-span-2"
            label={label('الوصف (بالعربية)', 'Description (Arabic)')}
            dir="rtl"
          >
            <TextArea
              maxLength={200}
              showCount
              placeholder="اكتب وصفًا مختصرًا للمنتج بالعربية..."
              value={edit.description_ar ?? ''}
              onChange={(event) =>
                setEdit({ ...edit, description_ar: event.target.value })
              }
            />
          </Field>

          <Field
            className="sm:col-span-2"
            label={label('السعر', 'Price')}
            required
          >
            <TextInput
              type="number"
              numeric={{
                kind: 'money',
                currency: site.currency,
                allowZero: true,
              }}
              prefix={label('ج.م', 'EGP')}
              placeholder="0.00"
              key={edit.id}
              defaultValue={
                edit.price_minor === null
                  ? ''
                  : edit.price_minor / 10 ** currencyDigits(site.currency)
              }
              onChange={(event) => {
                if (
                  validateNumericValue(event.target.value, {
                    kind: 'money',
                    currency: site.currency,
                    allowZero: true,
                  })
                )
                  return;
                setEdit({
                  ...edit,
                  price_minor:
                    event.target.value === ''
                      ? null
                      : Math.round(
                          Number(event.target.value) *
                            10 ** currencyDigits(site.currency),
                        ),
                });
              }}
            />
          </Field>

          <div className="sm:col-span-2 grid gap-3 rounded-2xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-4">
            <Switch
              checked={!!edit.active}
              onCheckedChange={(checked) =>
                setEdit({ ...edit, active: checked })
              }
              label={label('إظهار على الموقع', 'Show on website')}
              description={label(
                'عرض هذا المنتج في قائمة الطلب الإلكتروني',
                'Display this product on the storefront menu',
              )}
            />
            <div className="border-t border-solid border-[#E7DFD8] pt-3">
              <Switch
                checked={!!edit.available}
                onCheckedChange={(checked) =>
                  setEdit({ ...edit, available: checked })
                }
                label={label('متاح للطلب', 'Availability')}
                description={label(
                  'تفعيل أو إيقاف إمكانية طلب المنتج حاليًا',
                  'Allow customers and cashiers to order this product',
                )}
              />
            </div>
          </div>
        </SectionCard>

        {/* Right/Side Column: Image Upload + Live Preview */}
        <div className="grid gap-5 lg:col-span-5">
          <SectionCard
            title={label('صورة المنتج', 'Product Image')}
            icon="imagePlus"
          >
            <ImageUpload
              disabled={uploading || busy}
              file={imageFile}
              previewUrl={edit.image ?? ''}
              title={
                edit.image
                  ? tr('Replace product image')
                  : tr('Upload product image')
              }
              hint="PNG, JPG or WebP"
              onInvalid={setError}
              onChange={(file) => void uploadImage(file)}
              onRemove={() => setEdit({ ...edit, image: '' })}
            />
          </SectionCard>

          <SectionCard title={label('معاينة', 'Preview')} icon="eye">
            <div className="flex items-center gap-4 rounded-2xl border border-solid border-[#EFE9E3] bg-[#FAF7F4] p-3.5">
              <AppImage
                src={edit.image}
                alt={previewName}
                size="lg"
                rounded="2xl"
                fallbackIcon="coffee"
              />
              <div className="min-w-0 flex-1">
                <strong className="block truncate text-base font-extrabold text-[#211613]">
                  {previewName}
                </strong>
                <p className="!mt-1 text-sm font-bold text-[#741F28]">
                  {tr(previewPrice)}
                </p>
                <div className="mt-2">
                  <StatusBadge
                    tone={
                      edit.active && edit.available
                        ? 'success'
                        : edit.active
                          ? 'warning'
                          : 'neutral'
                    }
                    dot
                  >
                    {edit.active
                      ? edit.available
                        ? tr('Available')
                        : tr('Sold out')
                      : tr('Hidden')}
                  </StatusBadge>
                </div>
              </div>
            </div>
          </SectionCard>
        </div>

        {scope && (
          <>
            {scope.organization.branches.length > 1 && (
              <div className="lg:col-span-12 sm:max-w-xs">
                <Field
                  label={label('فرع تقدير التكلفة', 'Cost estimate branch')}
                >
                  <Select
                    value={scope.branchId}
                    disabled={busy || recipeBranchLocked}
                    onChange={(event) => setRecipeBranch(event.target.value)}
                  >
                    {scope.organization.branches.map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}
            {isEditing && (
              <details className="lg:col-span-12 rounded-xl border border-[#EFE9E3] bg-[#FAF7F4] p-3">
                <summary className="cursor-pointer font-semibold">
                  {label('إعدادات الوصفة المتقدمة', 'Advanced recipe settings')}
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  {!!product?.variants.length && (
                    <Field label={label('الحجم أو الخيار', 'Variant')}>
                      <Select
                        value={target.variant_id}
                        disabled={busy || ingredientEditing}
                        onChange={(e) =>
                          setRecipeTarget({
                            ...target,
                            variant_id: e.target.value,
                          })
                        }
                      >
                        <option value="">
                          {label('الوصفة الأساسية', 'Base recipe')}
                        </option>
                        {product.variants.map((row) => (
                          <option key={row.id} value={row.id}>
                            {isArabic && row.name_ar ? row.name_ar : row.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  {!!product?.modifiers.length && (
                    <Field label={label('الإضافة', 'Modifier')}>
                      <Select
                        value={target.modifier_id}
                        disabled={busy || ingredientEditing}
                        onChange={(e) =>
                          setRecipeTarget({
                            ...target,
                            modifier_id: e.target.value,
                          })
                        }
                      >
                        <option value="">
                          {label('بدون إضافة', 'No modifier')}
                        </option>
                        {product.modifiers.map((row) => (
                          <option key={row.id} value={row.id}>
                            {isArabic && row.name_ar ? row.name_ar : row.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  <Field label={label('نوع الطلب', 'Order type')}>
                    <Select
                      value={target.fulfillment}
                      disabled={busy || ingredientEditing}
                      onChange={(e) =>
                        setRecipeTarget({
                          ...target,
                          fulfillment: e.target.value,
                        })
                      }
                    >
                      <option value="all">
                        {label('جميع الطلبات', 'All order types')}
                      </option>
                      <option value="counter">
                        {label('الكاشير', 'Counter')}
                      </option>
                      <option value="collection">
                        {label('استلام', 'Collection')}
                      </option>
                      <option value="delivery">
                        {label('توصيل', 'Delivery')}
                      </option>
                    </Select>
                  </Field>
                </div>
              </details>
            )}
            <ProductRecipe
              key={`${edit.id}:${targetKey}`}
              scope={scope}
              recipe={recipe}
              price={Number(variant?.price_minor ?? edit.price_minor ?? 0)}
              showProfit={!target.modifier_id}
              update={updateRecipe}
              busy={busy}
              loading={recipeLoading}
              error={recipeError}
              onEditing={setIngredientEditing}
            />
          </>
        )}

        {/* Bottom sticky action bar */}
        <div className="lg:col-span-12 flex flex-wrap items-center justify-end gap-3 rounded-2xl border border-solid border-[#E7DFD8] bg-white px-5 py-3.5 shadow-sm">
          <UIButton
            tone="secondary"
            disabled={busy || uploading}
            onClick={closeEditor}
          >
            {tr('Cancel')}
          </UIButton>
          <UIButton
            type="submit"
            tone="primary"
            leadingIcon="check"
            disabled={busy || uploading || !!imageFile || saveBlocked}
            loading={busy}
          >
            {uploading ? tr('Uploading image…') : tr('Save product')}
          </UIButton>
        </div>
      </form>
    </section>
  );
}
