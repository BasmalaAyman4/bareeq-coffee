import type { DashboardController } from '../hooks/use-dashboard';
import { UIButton } from '@/components/ui/button';
import { AppIcon, type AppIconName } from '@/components/ui/icon';
import { BrandAvatar, BrandWordmark } from '@/components/brand';
import { useI18n } from '@/i18n/i18n-provider';
import { cn } from '@/lib/utils';

type NavLink = {
  id: string;
  label: string;
  icon: AppIconName;
  badge?: number;
};

export function DashboardSidebar({
  founder,
  view,
  setView,
  unreadCount,
  permittedOrders,
  mobileOpen = false,
  closeMobile,
}: DashboardController & {
  mobileOpen?: boolean;
  closeMobile?: () => void;
}) {
  const { t, isArabic } = useI18n();
  const label = (ar: string, en: string) => (isArabic ? ar : en);

  if (!founder) {
    const cashierLinks: NavLink[] = [
      { id: 'counter', label: t('newCounterOrder'), icon: 'packagePlus' },
      { id: 'orders', label: t('orders'), icon: 'clipboardList' },
    ];
    return (
      <nav
        className="dashboard-cashier-nav"
        aria-label={label('التنقل في لوحة التحكم', 'Dashboard navigation')}
      >
        <div className="dashboard-nav-group">
          {cashierLinks.map((link) => (
            <UIButton
              key={link.id}
              tone="quiet"
              aria-current={view === link.id ? 'page' : undefined}
              onClick={() => setView(link.id)}
            >
              <span className="dashboard-nav-icon">
                <AppIcon name={link.icon} size={19} />
                {link.id === 'orders' && unreadCount > 0 && (
                  <span className="order-unread-badge">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </span>
              <span>{link.label}</span>
            </UIButton>
          ))}
        </div>
      </nav>
    );
  }

  const activeOrdersCount = (permittedOrders ?? []).filter(
    (o) =>
      ![
        'completed',
        'cancelled',
        'payment_rejected',
        'awaiting_receipt',
      ].includes(o.status),
  ).length;

  const groups: { title: string; links: NavLink[] }[] = [
    {
      title: label('الرئيسية', 'GENERAL'),
      links: [
        {
          id: 'overview',
          label: label('نظرة عامة', 'Overview'),
          icon: 'overview',
        },
        {
          id: 'orders',
          label: label('الطلبات', 'Orders'),
          icon: 'orders',
          badge: activeOrdersCount > 0 ? activeOrdersCount : undefined,
        },
        {
          id: 'payments',
          label: label('سجل المدفوعات', 'Payment History'),
          icon: 'payments',
        },
        {
          id: 'menu',
          label: label('القائمة', 'Menu Management'),
          icon: 'menu',
        },
      ],
    },
    {
      title: label('المخزون والتوريد', 'INVENTORY MANAGEMENT'),
      links: [
        {
          id: 'inventory_overview',
          label: label('نظرة عامة للمخزون', 'Inventory Overview'),
          icon: 'inventoryOverview',
        },
        {
          id: 'inventory',
          label: label('أصناف المخزون', 'Stock Items'),
          icon: 'inventory',
        },
        {
          id: 'vendors',
          label: label('الموردون', 'Vendors'),
          icon: 'vendors',
        },
        {
          id: 'purchases',
          label: label('المشتريات', 'Purchases'),
          icon: 'purchases',
        },
        {
          id: 'recipes',
          label: label('الوصفات', 'Recipes'),
          icon: 'recipes',
        },
        {
          id: 'movements',
          label: label('حركات المخزون', 'Stock Movements'),
          icon: 'movements',
        },
        {
          id: 'waste',
          label: label('الهالك', 'Wastage'),
          icon: 'wastage',
        },
        {
          id: 'counts',
          label: label('الجرد', 'Stock Count'),
          icon: 'counts',
        },
      ],
    },
    {
      title: label('إدارة الأعمال', 'BUSINESS MANAGEMENT'),
      links: [
        {
          id: 'branches',
          label: label('الفروع', 'Branches'),
          icon: 'settings',
        },
        {
          id: 'zones',
          label: label('مناطق التوصيل', 'Delivery Zones'),
          icon: 'settings',
        },
        {
          id: 'expenses',
          label: label('المصروفات', 'Expenses'),
          icon: 'expenses',
        },
        {
          id: 'reports',
          label: label('التقارير والتحليلات', 'Reports & Analytics'),
          icon: 'reports',
        },
        {
          id: 'employees',
          label: label('الموظفون والصلاحيات', 'Employees & Permissions'),
          icon: 'employees',
        },
        {
          id: 'settings',
          label: label('الإعدادات', 'Settings'),
          icon: 'settings',
        },
      ],
    },
  ];

  return (
    <nav
      className="flex h-full flex-col px-3.5 py-5"
      aria-label={label('التنقل في لوحة التحكم', 'Dashboard navigation')}
    >
      <div className="flex items-center justify-between gap-3 border-b border-[#E7DFD8] px-2 pb-4">
        <div className="flex items-center gap-3 min-w-0">
          <BrandAvatar size="md" />
          <BrandWordmark
            name="bareeq"
            subtitle={label('لوحة المؤسس', 'Founder Dashboard')}
          />
        </div>
        {mobileOpen && closeMobile && (
          <UIButton
            tone="quiet"
            size="icon"
            leadingIcon="x"
            onClick={closeMobile}
            aria-label={label('إغلاق القائمة', 'Close menu')}
            className="lg:hidden"
          />
        )}
      </div>

      <div className="mt-2 flex-1 divide-y divide-[#E7DFD8]">
        {groups.map((group) => (
          <div className="grid gap-1 py-3.5" key={group.title}>
            <p className="!m-0 mb-1.5 px-2.5 text-[11px] font-bold tracking-wider text-[#8A7D77]">
              {group.title}
            </p>
            {group.links.map((link) => {
              const active = view === link.id;
              return (
                <button
                  key={link.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setView(link.id);
                    closeMobile?.();
                  }}
                  className={cn(
                    'flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-xl border-0 px-3 py-2 text-start text-[13px] font-semibold transition',
                    active
                      ? 'bg-[#741F28] text-white shadow-[0_4px_12px_rgba(116,31,40,0.2)]'
                      : 'bg-transparent text-[#3D2E29] hover:bg-[#EAE3DD] hover:text-[#4B1519]',
                  )}
                >
                  <AppIcon name={link.icon} size={18} />
                  <span className="min-w-0 flex-1 truncate">{link.label}</span>
                  {typeof link.badge === 'number' && (
                    <span
                      className={cn(
                        'inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none',
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[#741F28] text-white',
                      )}
                    >
                      {link.badge > 99 ? '99+' : link.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}
