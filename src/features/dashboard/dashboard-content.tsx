import type { OfflineRegisterController } from '@/features/counter/offline/use-offline-register';
import { PasswordForm } from '@/features/auth/password-form';
import { MenuEditor } from '@/features/catalog/menu-editor';
import { CounterOrder } from '@/features/counter/counter-order';
import { ActiveOrders } from '@/features/orders/components/active-orders';
import { OrdersTable } from '@/features/orders/components/orders-table';
import { PaymentHistory } from '@/features/orders/components/payment-history';
import { DailyReport } from '@/features/reports/daily-report';
import { OrganizationSettings } from '@/features/organizations/organization-settings';
import { OperationsConfig } from '@/features/organizations/operations-config';
import { InventoryWorkspace } from '@/features/inventory/inventory-workspace';
import { ManagementWorkspace } from '@/features/management/management-workspace';
import { FounderOverview } from './founder-overview';
import { PageHeader } from '@/components/ui/page-header';
import { useI18n } from '@/i18n/i18n-provider';
import type { DashboardController } from './hooks/use-dashboard';

export function DashboardContent({
  controller,
  offline,
}: {
  controller: DashboardController;
  offline?: OfflineRegisterController;
}) {
  const { view, founder } = controller;
  const { isArabic } = useI18n();
  const label = (ar: string, en: string) => (isArabic ? ar : en);

  if (!founder) {
    return (
      <>
        <div hidden={view !== 'counter'}>
          <CounterOrder
            key={controller.userId}
            userId={controller.userId ?? undefined}
            offline={offline}
          />
        </div>
        {view === 'orders' && <OrdersTable {...controller} />}
        {view === 'active-orders' && <ActiveOrders {...controller} />}
      </>
    );
  }

  if (view === 'overview') {
    return <FounderOverview controller={controller} />;
  }

  if (view === 'orders') {
    return <OrdersTable {...controller} />;
  }

  if (['branches', 'zones'].includes(view) && controller.identity.data?.user)
    return (
      <OperationsConfig
        key={view}
        userId={controller.identity.data.user}
        mode={view as 'branches' | 'zones'}
      />
    );

  if (view === 'payments') {
    return <PaymentHistory {...controller} />;
  }

  if (
    ['counts', 'expenses', 'employees'].includes(view) &&
    controller.identity.data?.user
  ) {
    return (
      <ManagementWorkspace
        key={view}
        userId={controller.identity.data.user}
        module={view as 'counts' | 'expenses' | 'employees'}
      />
    );
  }

  const inventoryViews = {
    inventory_overview: 'items',
    inventory: 'items',
    vendors: 'vendors',
    purchases: 'purchases',
    movements: 'movements',
    waste: 'waste',
  } as const;

  if (view in inventoryViews && controller.identity.data?.user) {
    return (
      <InventoryWorkspace
        key={view}
        userId={controller.identity.data.user}
        section={inventoryViews[view as keyof typeof inventoryViews]}
      />
    );
  }

  switch (view) {
    case 'password':
      return <PasswordForm founder />;
    case 'reports':
      return <DailyReport />;
    case 'recipes':
    case 'menu':
      return <MenuEditor userId={controller.identity.data?.user} />;
    case 'settings':
      return (
        <section className="grid gap-5">
          <PageHeader
            icon="settings"
            title={label('الإعدادات', 'Settings')}
            subtitle={label(
              'إدارة بيانات النشاط التجاري، الدفع عبر إنستاباي، وكلمات المرور',
              'Manage business profile, InstaPay branch details, and password access',
            )}
          />
          {controller.identity.data?.user && (
            <OrganizationSettings userId={controller.identity.data.user} />
          )}
          <PasswordForm founder />
        </section>
      );
    default:
      return <FounderOverview controller={controller} />;
  }
}
