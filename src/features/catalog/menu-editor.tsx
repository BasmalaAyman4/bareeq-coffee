import { useMemo, useState } from 'react';
import { useCopy, useI18n } from '@/i18n/i18n-provider';
import { UIButton } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { Select } from '@/components/ui/select';
import { StatusBadge } from '@/components/ui/status-badge';
import { DataTable, TablePagination } from '@/components/ui/table';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { FilterBar, FilterPills } from '@/components/ui/filter-bar';
import { ErrorBanner } from '@/components/ui/feedback';
import { AppImage } from '@/components/ui/app-image';
import { DeleteProductModal } from '@/features/catalog/components/delete-product-modal';
import { ProductEditorModal } from '@/features/catalog/components/product-editor-modal';
import { useMoney } from '@/i18n/use-money';
import type { Product } from '@/types/catalog';
import { useMenuEditor } from '@/features/catalog/hooks/use-menu-editor';
import { catalogLabel } from '@/i18n/catalog-label';

export function MenuEditor({ userId }: { userId?: string }) {
  const tr = useCopy();
  const money = useMoney();
  const { language, isArabic } = useI18n();
  const label = (ar: string, en: string) => (isArabic ? ar : en);

  const controller = useMenuEditor(userId);
  const {
    menu,
    edit,
    setDeleting,
    setEdit,
    error,
    setError,
    setImageFile,
    search,
    setSearch,
    page,
    setPage,
    pageSize,
    products,
    blankProduct,
    editProduct,
  } = controller;

  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [recipeFilter, setRecipeFilter] = useState('all');
  const recipeStatuses = controller.recipeStatuses.data;
  const recipeLabels = {
    complete: label('مكتملة', 'Complete'),
    incomplete: label('غير مكتملة', 'Incomplete'),
    not_tracked: label('لا يُتتبّع', 'Not tracked'),
  };

  const stats = useMemo(() => {
    const total = products.length;
    const available = products.filter((p) => p.active && p.available).length;
    const soldOut = products.filter((p) => p.active && !p.available).length;
    const hidden = products.filter((p) => !p.active).length;
    return { total, available, soldOut, hidden };
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (recipeFilter !== 'all' && recipeStatuses?.[p.id] !== recipeFilter)
        return false;
      if (categoryFilter !== 'all' && p.category_id !== categoryFilter)
        return false;
      if (statusFilter === 'available' && !(p.active && p.available))
        return false;
      if (statusFilter === 'soldout' && !(p.active && !p.available))
        return false;
      if (statusFilter === 'hidden' && p.active) return false;
      if (
        q &&
        ![p.name, p.name_ar, p.category, p.slug]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      )
        return false;
      return true;
    });
  }, [
    products,
    categoryFilter,
    statusFilter,
    search,
    recipeFilter,
    recipeStatuses,
  ]);

  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / pageSize)),
  );
  const paged = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  if (edit) {
    return (
      <>
        <ProductEditorModal {...controller} />
        <DeleteProductModal {...controller} />
      </>
    );
  }

  return (
    <section className="grid gap-4">
      <PageHeader
        icon="menu"
        title={label('القائمة والمنتجات', 'Menu Management')}
        subtitle={label(
          'التغييرات هنا تُحدّث قائمة موقع بريق والكاشير فور الحفظ',
          'Changes here update the Bareeq website menu and cashier catalog after saving',
        )}
        actions={
          <UIButton
            tone="primary"
            leadingIcon="plus"
            onClick={() => {
              setError('');
              setImageFile(null);
              setEdit(blankProduct());
            }}
          >
            {tr('Add product')}
          </UIButton>
        }
      />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          icon="coffee"
          label={label('إجمالي المنتجات', 'Total Products')}
          value={stats.total}
          onClick={() => setStatusFilter('all')}
          active={statusFilter === 'all'}
        />
        <StatCard
          tone="success"
          icon="checkCircle"
          label={label('متاح للطلب', 'Available')}
          value={stats.available}
          onClick={() => setStatusFilter('available')}
          active={statusFilter === 'available'}
        />
        <StatCard
          tone="warning"
          icon="alertTriangle"
          label={label('نفد مؤقتًا', 'Sold Out')}
          value={stats.soldOut}
          onClick={() => setStatusFilter('soldout')}
          active={statusFilter === 'soldout'}
        />
        <StatCard
          icon="xCircle"
          label={label('مخفي من الموقع', 'Hidden')}
          value={stats.hidden}
          onClick={() => setStatusFilter('hidden')}
          active={statusFilter === 'hidden'}
        />
      </section>

      <FilterBar
        pills={
          <FilterPills
            value={statusFilter}
            onChange={(v) => {
              setStatusFilter(v);
              setPage(1);
            }}
            options={[
              { id: 'all', label: label('الكل', 'All'), count: stats.total },
              {
                id: 'available',
                label: tr('Available'),
                count: stats.available,
              },
              {
                id: 'soldout',
                label: tr('Sold out'),
                count: stats.soldOut,
              },
              { id: 'hidden', label: tr('Hidden'), count: stats.hidden },
            ]}
          />
        }
      >
        <SearchInput
          aria-label={tr('Search menu products')}
          placeholder={tr('Search products')}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          onClear={() => {
            setSearch('');
            setPage(1);
          }}
        />
        <Select
          wrapperClassName="lg:w-56"
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="all">{label('جميع الفئات', 'All categories')}</option>
          {menu.data?.categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {isArabic && cat.name_ar ? cat.name_ar : cat.name}
            </option>
          ))}
        </Select>
      </FilterBar>

      {error && <ErrorBanner message={tr(error)} />}
      <Select
        wrapperClassName="sm:w-56"
        aria-label={label('حالة الوصفة', 'Recipe status')}
        value={recipeFilter}
        onChange={(event) => {
          setRecipeFilter(event.target.value);
          setPage(1);
        }}
      >
        <option value="all">
          {label('كل حالات الوصفات', 'All recipe statuses')}
        </option>
        {Object.entries(recipeLabels).map(([value, caption]) => (
          <option key={value} value={value}>
            {caption}
          </option>
        ))}
      </Select>

      <DataTable
        title={label('المنتجات', 'Products')}
        count={filtered.length}
        rows={paged}
        empty={
          search
            ? tr('No products match this search.')
            : tr('No products yet. Add your first menu product.')
        }
        footer={
          filtered.length > 0 ? (
            <TablePagination
              page={currentPage}
              total={filtered.length}
              pageSize={pageSize}
              onPage={setPage}
            />
          ) : undefined
        }
        mobileCard={(product: Product) => (
          <div className="grid gap-3">
            <div className="flex items-center gap-3">
              <AppImage
                src={product.image}
                alt={catalogLabel(product, language)}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <strong className="block truncate text-sm text-[#211613]">
                  {catalogLabel(product, language)}
                </strong>
                <span className="text-xs text-[#7A6E68]">
                  {language === 'ar' && product.category_ar
                    ? product.category_ar
                    : product.category}{' '}
                  ·{' '}
                  {product.price_minor === null
                    ? '—'
                    : tr(money(product.price_minor))}
                </span>
              </div>
              <StatusBadge
                dot
                tone={
                  product.active && product.available
                    ? 'success'
                    : product.active
                      ? 'warning'
                      : 'neutral'
                }
              >
                {product.active
                  ? product.available
                    ? tr('Available')
                    : tr('Sold out')
                  : tr('Hidden')}
              </StatusBadge>
            </div>
            <div className="flex gap-2">
              <UIButton
                size="sm"
                tone="secondary"
                leadingIcon="edit"
                className="flex-1"
                onClick={() => {
                  setError('');
                  editProduct(product);
                }}
              >
                {tr('View / edit')}
              </UIButton>
              <UIButton
                size="icon"
                tone="secondary"
                leadingIcon="trash"
                className="text-[#B42318] hover:bg-[#FDECEC]"
                aria-label={`Delete ${product.name}`}
                onClick={() => {
                  setError('');
                  setDeleting(product);
                }}
              />
            </div>
          </div>
        )}
        columns={[
          {
            key: 'product',
            header: tr('Product'),
            cell: (product: Product) => (
              <div className="flex min-w-48 items-center gap-3">
                <AppImage
                  src={product.image}
                  alt={catalogLabel(product, language)}
                  size="sm"
                />
                <div className="min-w-0">
                  <strong className="block truncate">
                    {catalogLabel(product, language)}
                  </strong>
                  <span className="text-xs text-[#8A7D77]">{product.slug}</span>
                </div>
              </div>
            ),
          },
          {
            key: 'category',
            header: tr('Category'),
            cell: (product: Product) => (
              <StatusBadge tone="neutral">
                {language === 'ar' && product.category_ar
                  ? product.category_ar
                  : product.category}
              </StatusBadge>
            ),
          },
          {
            key: 'price',
            header: tr('Price'),
            align: 'end',
            cell: (product: Product) => (
              <strong>
                {product.price_minor === null
                  ? '—'
                  : tr(money(product.price_minor))}
              </strong>
            ),
          },
          {
            key: 'availability',
            header: tr('Availability'),
            cell: (product: Product) => (
              <StatusBadge
                dot
                tone={
                  product.active && product.available
                    ? 'success'
                    : product.active
                      ? 'warning'
                      : 'neutral'
                }
              >
                {product.active
                  ? product.available
                    ? tr('Available')
                    : tr('Sold out')
                  : tr('Hidden')}
              </StatusBadge>
            ),
          },
          {
            key: 'recipe',
            header: label('حالة الوصفة', 'Recipe Status'),
            cell: (product) =>
              recipeLabels[recipeStatuses?.[product.id] ?? 'incomplete'] &&
              recipeStatuses?.[product.id]
                ? recipeLabels[recipeStatuses[product.id]]
                : '—',
          },
          {
            key: 'action',
            header: tr('Action'),
            align: 'end',
            cell: (product: Product) => (
              <div className="inline-flex justify-end gap-2">
                <UIButton
                  tone="secondary"
                  size="xs"
                  leadingIcon="edit"
                  onClick={() => {
                    setError('');
                    editProduct(product);
                  }}
                >
                  {tr('View / edit')}
                </UIButton>
                <UIButton
                  tone="secondary"
                  size="icon"
                  leadingIcon="trash"
                  className="size-8 rounded-lg text-[#B42318] hover:bg-[#FDECEC]"
                  aria-label={`Delete ${product.name}`}
                  title={tr('Delete product')}
                  onClick={() => {
                    setError('');
                    setDeleting(product);
                  }}
                />
              </div>
            ),
          },
        ]}
      />

      <DeleteProductModal {...controller} />
    </section>
  );
}
