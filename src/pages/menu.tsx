import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CakeSlice,
  Coffee,
  Croissant,
  CupSoda,
  Leaf,
  ShoppingCart,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { useCart } from '@/features/cart/hooks/use-cart';
import { ProductCard } from '@/features/catalog/components/product-card';
import { price } from '@/features/catalog/format-price';
import { useMenu, useProducts } from '@/features/catalog/hooks/use-menu';
import { useCopy, useI18n } from '@/i18n/i18n-provider';
import Link from '@/router';

function CategoryChipIcon({ name }: { name: string }) {
  switch (name) {
    case 'Coffee':
      return (
        <Coffee className="size-3.5" strokeWidth={1.85} aria-hidden="true" />
      );
    case 'Matcha':
      return (
        <Leaf className="size-3.5" strokeWidth={1.85} aria-hidden="true" />
      );
    case 'Refreshers':
      return (
        <CupSoda className="size-3.5" strokeWidth={1.85} aria-hidden="true" />
      );
    case 'Cakes & Sweets':
      return (
        <CakeSlice className="size-3.5" strokeWidth={1.85} aria-hidden="true" />
      );
    case 'Savory':
      return (
        <Croissant className="size-3.5" strokeWidth={1.85} aria-hidden="true" />
      );
    default:
      return (
        <Sparkles className="size-3.5" strokeWidth={1.85} aria-hidden="true" />
      );
  }
}

export function MenuPage({ category: initial = 'All' }: { category?: string }) {
  const tr = useCopy();
  const { isArabic } = useI18n();
  const { cart } = useCart();

  const products = useProducts();
  const menu = useMenu();
  const [category, setCategory] = useState(initial);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(12);
  const groups = ['All', ...(menu.data?.categories.map((c) => c.name) ?? [])];
  useEffect(() => {
    const c = new URLSearchParams(location.search).get('category');
    if (initial === 'All' && c && groups.includes(c)) setCategory(c);
  }, [initial, menu.data]);
  const results = products.filter(
    (p) =>
      (category === 'All' || p.category === category) &&
      `${p.name} ${p.name_ar ?? ''} ${tr(p.name)}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  function filter(c: string) {
    setCategory(c);
    setLimit(12);
    if (initial === 'All')
      history.replaceState(
        {},
        '',
        location.pathname +
          (c === 'All' ? '' : '?category=' + encodeURIComponent(c)),
      );
  }

  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const cartSubtotalMinor = cart.reduce((sum, line) => {
    const p = products.find((item) => item.id === line.id);
    if (!p) return sum;
    const unitMinor =
      (p.variants.find((v) => v.id === line.variant_id)?.price_minor ??
        p.price_minor ??
        0) +
      p.modifiers
        .filter((m) => line.modifier_ids.includes(m.id))
        .reduce((n, m) => n + m.price_minor, 0);
    return sum + line.quantity * unitMinor;
  }, 0);

  return (
    <div
      className={
        'wrap page-content ' +
        (initial === 'Savory'
          ? 'savory-page'
          : initial === 'Cakes & Sweets'
            ? 'cakes-page'
            : 'menu-page') +
        (cartCount > 0 ? ' has-mobile-cart-bar' : '')
      }
    >
      <div className="page-heading menu-page-heading">
        <p className="eyebrow menu-eyebrow">
          {initial === 'All' ? tr('Menu') : tr(initial)}
        </p>
        <h1>
          {initial === 'Cakes & Sweets'
            ? tr('A shine in every bite.')
            : initial === 'Savory'
              ? tr('Fresh bites. Brighter days.')
              : tr('Our Menu')}
        </h1>
      </div>
      {initial === 'Savory' && (
        <div className="savory-banner">
          <img
            src="/assets/sandwich.webp"
            alt={tr('Bareeq sandwich photography')}
            width="1200"
            height="1600"
          />
          <div>
            <h2>
              {tr('Fresh Bites,')}
              <br />
              {tr('Brighter Days')}
            </h2>
            <p>{tr('Explore Bareeq’s savory menu.')}</p>
            <a className="button light" href="#menu-grid">
              {tr('Explore Savory →')}
            </a>
          </div>
        </div>
      )}
      <div className="menu-controls" id="menu-grid">
        <SearchInput
          type="search"
          aria-label={tr('Search menu')}
          placeholder={isArabic ? 'ابحث عن منتج...' : 'Search for a product…'}
          wrapperClassName="menu-search"
          className="menu-search-input"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setLimit(12);
          }}
        />
        {initial === 'All' && (
          <div className="filters" aria-label={tr('Menu categories')}>
            {groups.map((c) => (
              <Button
                key={c}
                variant="ghost"
                className={'filter ' + (c === category ? 'selected' : '')}
                aria-pressed={c === category}
                onClick={() => filter(c)}
              >
                {c !== 'All' && <CategoryChipIcon name={c} />}
                <span>{tr(c)}</span>
              </Button>
            ))}
          </div>
        )}
      </div>
      <div className="results-line">
        <p role="status">
          {results.length} {tr(results.length === 1 ? 'item' : 'items')}
        </p>
        <p>{tr('Current menu prices in EGP.')}</p>
      </div>
      {results.length ? (
        <div className="product-grid">
          {results.slice(0, limit).map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <h2>
            {menu.isPending
              ? tr('Loading the menu…')
              : menu.isError
                ? tr('Menu temporarily unavailable.')
                : tr('No matches just yet.')}
          </h2>
          <p>{tr('Try another product name or category.')}</p>
          <Button
            className="button"
            onClick={() => {
              setQuery('');
              filter(initial);
            }}
          >
            {tr('Reset filters')}
          </Button>
        </div>
      )}
      {results.length > limit && (
        <div className="load-more">
          <Button
            className="button outline"
            onClick={() => setLimit(limit + 12)}
          >
            {tr('Show more items (')}
            {results.length - limit})
          </Button>
        </div>
      )}

      {cartCount > 0 && (
        <aside
          className="mobile-menu-cart-bar"
          aria-label={isArabic ? 'ملخص السلة' : 'Cart summary'}
        >
          <div className="mobile-menu-cart-info">
            <ShoppingCart size={20} strokeWidth={1.85} aria-hidden="true" />
            <div className="mobile-menu-cart-meta">
              <span className="mobile-menu-cart-count">
                {cartCount} {tr(cartCount === 1 ? 'item' : 'items')}
              </span>
              <strong className="mobile-menu-cart-total">
                <bdi dir="ltr">{price(cartSubtotalMinor / 100, 'en')}</bdi>
              </strong>
            </div>
          </div>
          <Link href="/cart" className="mobile-menu-cart-cta">
            <span>{isArabic ? 'عرض السلة' : 'View cart'}</span>
            {isArabic ? (
              <ArrowLeft size={15} strokeWidth={2.2} aria-hidden="true" />
            ) : (
              <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
            )}
          </Link>
        </aside>
      )}
    </div>
  );
}
