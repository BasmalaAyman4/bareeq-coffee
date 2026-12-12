import { UIButton } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { useMoney } from '@/i18n/use-money';

import type { Controller } from '@/features/counter/hooks/use-counter-order';
import { useI18n } from '@/i18n/i18n-provider';
import { catalogLabel } from '@/i18n/catalog-label';
import { inventoryMessage } from '../inventory-availability';
import { Coffee, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CounterQuantityStepper } from './counter-quantity-stepper';
import type { CounterLine } from '../model';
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
  retryPending,
  validatingQuantity,
  setQuantity,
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
  | 'retryPending'
  | 'validatingQuantity'
  | 'setQuantity'
>) {
  const { t, language, isArabic } = useI18n();
  const money = useMoney();
  const locked = busy || retryPending || validatingQuantity;
  const [configuration, setConfiguration] = useState<Record<string, string>>(
    {},
  );
  const productLines = useMemo(() => {
    const grouped = new Map<string, CounterLine[]>();
    for (const line of lines) {
      const group = grouped.get(line.product.id) ?? [];
      group.push(line);
      grouped.set(line.product.id, group);
    }
    return grouped;
  }, [lines]);
  return (
    <div className="min-w-0 rounded-2xl border border-bareeq-espresso/10 bg-bareeq-ivory px-2 pb-2 shadow-sm sm:px-3 md:min-h-0 md:overflow-y-auto">
      <div className="sticky top-0 z-10 bg-bareeq-ivory pt-3">
        <div className="grid grid-cols-2 items-center gap-2 border-b border-bareeq-espresso/10 pb-2">
          <h2 className="col-span-2 !m-0 text-lg leading-tight sm:text-xl">
            {isArabic ? 'نقطة البيع' : 'Point of sale'}
          </h2>
          <Select
            value={branchId}
            disabled={!!lines.length || locked}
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
            wrapperClassName="w-full min-w-0"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch('')}
            placeholder={`${t('search')} ${t('menu').toLowerCase()}`}
          />
        </div>
        <div className="mb-2 flex gap-1.5 overflow-x-auto py-2">
          <UIButton
            tone={category === 'all' ? 'primary' : 'secondary'}
            className="!min-h-9 !shrink-0 !rounded-lg !px-3 !py-1.5"
            aria-pressed={category === 'all'}
            onClick={() => setCategory('all')}
          >
            {t('menu')}
          </UIButton>
          {menu.data?.categories.map((item) => (
            <UIButton
              key={item.id}
              tone={category === item.id ? 'primary' : 'secondary'}
              className="!min-h-9 !shrink-0 !rounded-lg !px-3 !py-1.5"
              aria-pressed={category === item.id}
              onClick={() => setCategory(item.id)}
            >
              {catalogLabel(item, language)}
            </UIButton>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,8.625rem),1fr))] items-stretch gap-2">
        {products.map((product) => {
          const status = productAvailability(product);
          const available = status.available && !inventory.isError;
          const group = productLines.get(product.id) ?? [];
          const line =
            group.find((item) => item.key === configuration[product.id]) ??
            group[0];
          const configurable =
            product.variants.length > 0 || product.modifiers.length > 0;
          const name = catalogLabel(product, language);
          // Legacy catalog photos include the storefront's plus badge in the lower corner.
          const legacyPhoto =
            /\/(?:catalog-20261006|assets\/products)\/[^/]+\.jpg(?:[?#]|$)/i.test(
              product.image ?? '',
            );
          const reason = inventory.isPending
            ? isArabic
              ? 'جاري فحص المخزون'
              : 'Checking inventory'
            : status.shortages.length
              ? isArabic
                ? 'المخزون غير كافٍ'
                : 'Insufficient stock'
              : inventoryMessage(
                  inventory.isError
                    ? { available: false, shortages: [] }
                    : status,
                  language,
                );
          return (
            <article
              key={product.id}
              className={
                'flex min-w-0 flex-col rounded-xl border border-solid p-2.5 transition-colors motion-reduce:transition-none ' +
                (line
                  ? 'border-bareeq-burgundy/65 bg-bareeq-blush/15'
                  : 'border-bareeq-espresso/15 bg-white')
              }
            >
              <div className="relative">
                <button
                  type="button"
                  className="block w-full min-w-0 appearance-none rounded-lg border-0 bg-transparent p-0 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bareeq-burgundy disabled:cursor-default disabled:opacity-100 motion-safe:transition-transform motion-safe:active:scale-[0.98]"
                  onClick={() => openProduct(product)}
                  disabled={
                    !available ||
                    locked ||
                    ((line?.quantity ?? 0) >= 99 && !configurable)
                  }
                  aria-label={name}
                >
                  <div className="relative grid h-24 place-items-center overflow-hidden rounded-lg bg-bareeq-cream/45">
                    {product.image ? (
                      <img
                        className={
                          legacyPhoto
                            ? 'absolute start-1/2 top-0 size-40 max-w-none -translate-x-1/2 object-cover object-top rtl:translate-x-1/2'
                            : 'h-24 w-full object-contain'
                        }
                        src={product.image}
                        alt=""
                        loading="lazy"
                      />
                    ) : (
                      <Coffee
                        size={28}
                        aria-hidden
                        className="text-bareeq-burgundy/45"
                      />
                    )}
                  </div>
                  <div className="pt-1.5">
                    <strong
                      className="line-clamp-2 h-9 break-words text-sm font-semibold leading-[18px] text-bareeq-espresso"
                      title={name}
                    >
                      {name}
                    </strong>
                    <span className="block truncate text-sm font-semibold text-bareeq-burgundy">
                      {product.price_minor === null
                        ? t('chooseSize')
                        : money(product.price_minor)}
                    </span>
                  </div>
                </button>
                {line && group.length > 1 && (
                  <Select
                    wrapperClassName="absolute inset-x-1 top-1"
                    className="!h-8 !min-h-8 !text-xs"
                    aria-label={
                      isArabic
                        ? 'خيارات الصنف في الطلب'
                        : 'Configuration in order'
                    }
                    value={line.key}
                    onChange={(event) =>
                      setConfiguration((previous) => ({
                        ...previous,
                        [product.id]: event.target.value,
                      }))
                    }
                  >
                    {group.map((item) => {
                      const labels = [
                        ...product.variants.filter(
                          (option) => option.id === item.variantId,
                        ),
                        ...product.modifiers.filter((option) =>
                          item.modifierIds.includes(option.id),
                        ),
                      ].map((option) => catalogLabel(option, language));
                      return (
                        <option key={item.key} value={item.key}>
                          {labels.join(' · ') || t('standard')}
                        </option>
                      );
                    })}
                  </Select>
                )}
              </div>
              <div className="mt-auto flex h-11 min-w-0 items-center gap-1">
                {!available && (
                  <p
                    className="!m-0 min-w-0 flex-1 text-xs font-medium !leading-tight text-bareeq-espresso/65"
                    title={inventoryMessage(status, language)}
                  >
                    {reason}
                  </p>
                )}
                {line ? (
                  <CounterQuantityStepper
                    compact
                    name={name}
                    quantity={line.quantity}
                    onChange={(value) => setQuantity(line.key, value)}
                    locked={locked}
                    canIncrease={available}
                  />
                ) : (
                  available && (
                    <UIButton
                      tone="outline"
                      size="xs"
                      className="h-8 w-full !font-medium !text-bareeq-burgundy"
                      disabled={locked}
                      onClick={() => openProduct(product)}
                    >
                      <Plus size={13} aria-hidden />
                      {isArabic ? 'إضافة' : 'Add'}
                    </UIButton>
                  )
                )}
              </div>
            </article>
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
