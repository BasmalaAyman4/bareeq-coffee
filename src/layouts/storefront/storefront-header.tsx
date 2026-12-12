import { useEffect, useState } from 'react';
import { useCopy } from '@/i18n/i18n-provider';
import { Brand, BrandMobileWordmark } from '@/components/brand';
import Link from '@/router';
import { ArrowUpRight, Bell, ShoppingBag } from 'lucide-react';
import { LanguageToggle } from '@/components/ui/language-toggle';
import { useI18n } from '@/i18n/i18n-provider';
import { getActiveTracking, trackingHref } from '@/lib/active-tracking';

export function StorefrontHeader({
  path,
  count,
}: {
  path: string;
  count: number;
}) {
  const tr = useCopy();
  const { t } = useI18n();
  const [activeToken, setActiveToken] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setActiveToken(getActiveTracking()[0]?.token ?? null);
    sync();
    window.addEventListener('bareeq:tracking', sync);
    window.addEventListener('storage', sync);
    window.addEventListener('focus', sync);
    return () => {
      window.removeEventListener('bareeq:tracking', sync);
      window.removeEventListener('storage', sync);
      window.removeEventListener('focus', sync);
    };
  }, []);

  const trackingTarget = activeToken ? trackingHref(activeToken) : '/scan';

  return (
    <header className="site-header wrap">
      <Link href="/" className="brand-link" aria-label={tr('Bareeq home')}>
        <Brand />
        <BrandMobileWordmark />
      </Link>
      <nav
        aria-label={tr('Main navigation')}
        className="main-nav"
        id="main-navigation"
      >
        {[
          ['/', t('home')],
          ['/menu', t('menu')],
          ['/cakes', t('cakes')],
          ['/savory', t('savory')],
          ['/locations', t('locations')],
        ].map(([href, label]) => (
          <Link
            key={href}
            href={href}
            aria-current={path === href ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      <div className="header-actions">
        <Link
          className="bag-link"
          href="/cart"
          aria-label={`${t('cart')}, ${count} ${t('items')}`}
        >
          <ShoppingBag size={21} />
          <span>{count}</span>
        </Link>
        <Link href="/menu" className="button header-order">
          {t('orderNow')} <ArrowUpRight size={16} />
        </Link>
        <Link
          href={trackingTarget}
          className="header-mobile-bell"
          aria-label={tr('Track your order')}
        >
          <Bell size={22} strokeWidth={1.65} aria-hidden="true" />
          {activeToken && (
            <span className="header-mobile-bell-dot" aria-hidden="true" />
          )}
        </Link>
        <LanguageToggle compact className="header-lang-toggle" />
      </div>
    </header>
  );
}
