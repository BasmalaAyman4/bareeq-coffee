import { UIButton } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { useMoney } from '@/i18n/use-money';

import type { Controller } from '@/features/counter/hooks/use-counter-order';
import { useI18n } from '@/i18n/i18n-provider';
import { catalogLabel } from '@/i18n/catalog-label';
import { inventoryMessage } from '../inventory-availability';
import { StatusBadge } from '@/components/ui/status-badge';
import { Select } from '@/components/ui/select';
export function CounterMenu({
  menu,
  category,
  setCategory,
  search,
  setSearch,
  products,
  openProduct,
  productAvailability,
  inventory,
  branchId,
  authorizedBranches,
  selectBranch,
  lines,
  busy,
}: Pick<
  Controller,
  | 'menu'
  | 'category'
  | 'setCategory'
  | 'search'
  | 'setSearch'
  | 'products'
  | 'openProduct'
  | 'productAvailability'
  | 'inventory'
  | 'branchId'
  | 'authorizedBranches'
  | 'selectBranch'
  | 'lines'
  | 'busy'
>) {
  const { t, language, isArabic } = useI18n();
  const money = useMoney();
  return (
    <div className="rounded-3xl border border-bareeq-espresso/10 bg-bareeq-ivory p-4 shadow-sm sm:p-5">
      <div className="flex flex-col justify-between gap-4 border-b border-bareeq-espresso/10 pb-4 sm:flex-row sm:items-center">
        <div>
          <p className="eyebrow !mb-1">{t('counterSale')}</p>
          <h2 className="!m-0 text-2xl">{t('newCounterOrder')}</h2>
        </div>
        <Select
          value={branchId}
          disabled={!!lines.length || busy}
          onChange={(e) => selectBranch(e.target.value)}
          aria-label={isArabic ? 'الفرع' : 'Branch'}
        >
          <option value="" disabled>
            {isArabic ? 'اختر الفرع' : 'Choose branch'}
          </option>
          {authorizedBranches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
        <SearchInput
          wrapperClassName="w-full sm:w-72 sm:flex-none"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onClear={() => setSearch('')}
          placeholder={`${t('search')} ${t('menu').toLowerCase()}`}
        />
      </div>
      <div className="my-4 flex gap-2 overflow-x-auto pb-1">
        <UIButton
          tone={category === 'all' ? 'primary' : 'secondary'}
          className="!min-h-9 !shrink-0 !rounded-lg !px-3 !py-1.5"
          onClick={() => setCategory('all')}
        >
          {t('menu')}
        </UIButton>
        {menu.data?.categories.map((item) => (
          <UIButton
            key={item.id}
            tone={category === item.id ? 'primary' : 'secondary'}
            className="!min-h-9 !shrink-0 !rounded-lg !px-3 !py-1.5"
            onClick={() => setCategory(item.id)}
          >
            {catalogLabel(item, language)}
          </UIButton>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-4">
        {products.map((product) => {
          const status = productAvailability(product);
          return (
            <button
              key={product.id}
              className="group overflow-hidden rounded-2xl border border-bareeq-espresso/10 bg-white text-start shadow-sm transition hover:-translate-y-0.5 hover:border-bareeq-burgundy/35 hover:shadow-md disabled:opacity-70 disabled:cursor-not-allowed"
              onClick={() => openProduct(product)}
              disabled={!status.available || inventory.isError}
            >
              <div className="aspect-[4/3] bg-bareeq-cream/55 p-3">
                {product.image ? (
                  <img
                    className="size-full object-contain mix-blend-multiply"
                    src={product.image}
                    alt=""
                  />
                ) : (
                  <div className="grid size-full place-items-center text-3xl">
                    ☕
                  </div>
                )}
              </div>
              <div className="p-3">
                <strong className="block min-h-10 leading-5 text-bareeq-espresso">
                  {catalogLabel(product, language)}
                </strong>
                <span className="mt-1 block text-sm font-bold text-bareeq-burgundy">
                  {product.price_minor === null
                    ? t('chooseSize')
                    : money(product.price_minor)}
                </span>
                {!status.available && (
                  <span className="mt-2 block text-xs font-semibold text-[#B42318]">
                    {inventory.isPending
                      ? isArabic
                        ? 'جارٍ التحقق من المخزون…'
                        : 'Checking inventory…'
                      : inventoryMessage(status, language)}
                  </span>
                )}
                {status.available && (
                  <span className="mt-2 block">
                    <StatusBadge tone="success">
                      {isArabic ? 'متوفر' : 'Available'}
                    </StatusBadge>
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
      {!products.length && (
        <p className="py-12 text-center text-bareeq-espresso/60">
          {t('noItems')}
        </p>
      )}
    </div>
  );
}
