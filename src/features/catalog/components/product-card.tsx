import { useCopy, useI18n } from '@/i18n/i18n-provider';
import { catalogLabel } from '@/i18n/catalog-label';
import { useCart } from '@/features/cart/hooks/use-cart';
import { useFavorites } from '@/features/catalog/hooks/use-favorites';
import { Picture } from '@/features/catalog/components/product-image';
import { price } from '@/features/catalog/format-price';
import Link from '@/router';
import { type Product } from '@/types/catalog';
import { Heart, Minus, Plus } from 'lucide-react';

export function ProductCard({ product }: { product: Product }) {
  const tr = useCopy();
  const { cart, add, quantity } = useCart();
  const { isFavorite, toggleFavorite } = useFavorites();
  const { language, isArabic, t } = useI18n();

  const name = catalogLabel(product, language);
  const productLines = cart.filter((line) => line.id === product.id);
  const inCartCount = productLines.reduce(
    (sum, line) => sum + line.quantity,
    0,
  );
  const activeLine = productLines[productLines.length - 1];
  const favorited = isFavorite(product.id);
  const displayPrice =
    product.price === null
      ? tr(price(product.price, language))
      : price(product.price, 'en');

  return (
    <article
      className={
        'product-card ' +
        (inCartCount > 0 ? 'in-cart ' : '') +
        (!product.available ? 'unavailable' : '')
      }
    >
      <div className="product-media">
        <Link href={'/product/' + product.slug} className="product-image">
          <Picture product={product} />
          {!product.available && (
            <span className="availability">{t('soldOut')}</span>
          )}
        </Link>
        <button
          type="button"
          className={'product-fav-button ' + (favorited ? 'is-favorited' : '')}
          aria-pressed={favorited}
          aria-label={
            isArabic
              ? favorited
                ? `إزالة ${name} من المفضلة`
                : `إضافة ${name} إلى المفضلة`
              : favorited
                ? `Remove ${name} from favorites`
                : `Add ${name} to favorites`
          }
          onClick={() => toggleFavorite(product.id)}
        >
          <Heart
            size={16}
            strokeWidth={1.9}
            fill={favorited ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
        </button>
      </div>

      <div className="product-info">
        <Link href={'/product/' + product.slug} className="product-title-link">
          <h3>{name}</h3>
        </Link>
        <span className="price">
          <bdi dir={product.price === null ? undefined : 'ltr'}>
            {displayPrice}
          </bdi>
        </span>
        <div className="product-actions">
          {inCartCount > 0 && activeLine ? (
            <div
              className="product-stepper"
              role="group"
              aria-label={`${t('quantity')} ${name}`}
            >
              <button
                type="button"
                className="product-stepper-btn product-stepper-minus"
                aria-label={tr('Decrease') + ' ' + name}
                onClick={() =>
                  quantity(activeLine.key, activeLine.quantity - 1)
                }
              >
                <Minus size={15} strokeWidth={2.2} aria-hidden="true" />
              </button>
              <span className="product-stepper-count" aria-live="polite">
                {inCartCount}
              </span>
              <button
                type="button"
                className="product-stepper-btn product-stepper-plus"
                aria-label={tr('Increase') + ' ' + name}
                disabled={!product.available}
                onClick={() => {
                  if (product.variants.length > 0) {
                    quantity(activeLine.key, activeLine.quantity + 1);
                  } else {
                    add(product.id);
                  }
                }}
              >
                <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="icon-button add-button"
              aria-label={`${t('addToOrder')} ${name}`}
              disabled={!product.available}
              onClick={() => add(product.id)}
            >
              <Plus size={18} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
