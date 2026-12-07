import { PasswordForm } from '@/features/auth/password-form';
import { MenuEditor } from '@/features/catalog/menu-editor';
import { CounterOrder } from '@/features/counter/counter-order';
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
}: {
  controller: DashboardController;
}) {
  const { view, founder } = controller;
  const { isArabic } = useI18n();
  const label = (ar: string, en: string) => (isArabic ? ar : en);

  if (!founder) {
    return (
      <>
        <div hidden={view !== 'counter'}>
          <CounterOrder />
        </div>
        {view === 'orders' && <OrdersTable {...controller} />}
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
    ['recipes', 'counts', 'expenses', 'employees'].includes(view) &&
    controller.identity.data?.user
  ) {
    return (
      <ManagementWorkspace
        key={view}
        userId={controller.identity.data.user}
        module={view as 'recipes' | 'counts' | 'expenses' | 'employees'}
      />
    );
  }

  const inventoryViews = {
    inventory_overview: 'overview',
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
        onNavigate={(next) => {
          if (next === 'items') controller.setView('inventory');
          else if (next === 'overview')
            controller.setView('inventory_overview');
          else controller.setView(next);
        }}
      />
    );
  }

  switch (view) {
    case 'password':
      return <PasswordForm founder />;
    case 'reports':
      return <DailyReport />;
    case 'menu':
      return <MenuEditor />;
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
