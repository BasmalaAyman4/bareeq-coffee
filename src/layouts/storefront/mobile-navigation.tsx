import { useCopy, useI18n } from '@/i18n/i18n-provider';
import Link from '@/router';
import { House, MapPin, ShoppingBag } from 'lucide-react';

export function ScanQrIcon({ size = 21 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <rect x="7" y="7" width="3.5" height="3.5" rx="0.6" />
      <rect x="13.5" y="7" width="3.5" height="3.5" rx="0.6" />
      <rect x="7" y="13.5" width="3.5" height="3.5" rx="0.6" />
      <path d="M14 14h3v3" />
    </svg>
  );
}

function MenuCupIllustration() {
  return (
    <svg
      viewBox="0 0 56 62"
      className="mobile-nav-cup-svg"
      aria-hidden="true"
      fill="none"
    >
      <ellipse cx="28" cy="57" rx="16" ry="3.2" fill="#4B1519" opacity="0.16" />
      <path
        d="M12.5 18.5h31l-4.2 34.2a4.5 4.5 0 0 1-4.5 3.9H21.2a4.5 4.5 0 0 1-4.5-3.9L12.5 18.5Z"
        fill="#E1B491"
        stroke="#4B1519"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M14 25.5h28l-1.5 14.5H15.5L14 25.5Z"
        fill="#ECC7AA"
        opacity="0.55"
      />
      <path
        d="M10.5 13.5a2 2 0 0 1 2-2h31a2 2 0 0 1 2 2v3.2a1.8 1.8 0 0 1-1.8 1.8H12.3a1.8 1.8 0 0 1-1.8-1.8v-3.2Z"
        fill="#741F28"
        stroke="#4B1519"
        strokeWidth="1.4"
      />
      <path
        d="M14.5 9.2a2.2 2.2 0 0 1 2.2-1.7h22.6a2.2 2.2 0 0 1 2.2 1.7l1.2 2.5H13.3l1.2-2.5Z"
        fill="#4B1519"
      />
      <rect x="20" y="9" width="16" height="1.6" rx="0.8" fill="#8C333B" />
      <text
        x="28"
        y="34"
        textAnchor="middle"
        fill="#5B1820"
        fontFamily="var(--font-ui)"
        fontSize="7.4"
        fontWeight="700"
        letterSpacing="-0.2"
      >
        bareeq
      </text>
      <text
        x="28"
        y="41.5"
        textAnchor="middle"
        fill="#741F28"
        fontFamily="var(--font-ui)"
        fontSize="6.4"
        fontWeight="600"
      >
        بريق
      </text>
    </svg>
  );
}

export function MobileNavigation({
  activeTab,
  count,
}: {
  activeTab: string;
  count: number;
}) {
  const tr = useCopy();
  const { t } = useI18n();

  const tabs = [
    { href: '/', label: t('home'), icon: House, kind: 'icon' as const },
    {
      href: '/scan',
      label: t('scan'),
      icon: ScanQrIcon,
      kind: 'icon' as const,
    },
    {
      href: '/menu',
      label: t('menu'),
      icon: MenuCupIllustration,
      kind: 'cup' as const,
    },
    {
      href: '/locations',
      label: t('locations'),
      icon: MapPin,
      kind: 'icon' as const,
    },
    {
      href: '/cart',
      label: t('cart'),
      icon: ShoppingBag,
      kind: 'icon' as const,
    },
  ];

  return (
    <nav className="mobile-nav" aria-label={tr('Mobile navigation')}>
      {tabs.map(({ href, label, icon: Icon, kind }) => {
        const current = activeTab === href;
        if (kind === 'cup') {
          return (
            <Link
              key={href}
              href={href}
              className="mobile-nav-link mobile-nav-link-center"
              aria-current={current ? 'page' : undefined}
            >
              <span className="mobile-nav-cup" aria-hidden="true">
                <MenuCupIllustration />
              </span>
              <span className="mobile-nav-label">{label}</span>
            </Link>
          );
        }
        return (
          <Link
            key={href}
            href={href}
            className="mobile-nav-link"
            aria-current={current ? 'page' : undefined}
            aria-label={
              href === '/cart'
                ? `${t('cart')}, ${count} ${t('items')}`
                : undefined
            }
          >
            <span className="mobile-nav-icon">
              <Icon size={21} strokeWidth={1.8} aria-hidden="true" />
              {href === '/cart' && count > 0 && (
                <span className="mobile-nav-count" aria-hidden="true">
                  {count > 99 ? '99+' : count}
                </span>
              )}
            </span>
            <span className="mobile-nav-label">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
