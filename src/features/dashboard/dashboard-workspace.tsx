import { isStaffAccessDenied } from '@/features/auth/hooks/staff-session-policy';
import { useOfflineRegister } from '@/features/counter/offline/use-offline-register';
import { useCopy } from '@/i18n/i18n-provider';
import { UIButton } from '@/components/ui/button';
import { ErrorBanner, NoticeBanner } from '@/components/ui/feedback';
import { PasswordForm } from '@/features/auth/password-form';
import { StaffLogin } from '@/features/auth/staff-login';
import { StaffLoading } from '@/features/auth/staff-loading';
import { OrderDetailsModal } from '@/features/orders/components/order-details-modal';
import { DashboardContent } from './dashboard-content';
import { useDashboard } from './hooks/use-dashboard';
import { DashboardHeader } from './layout/dashboard-header';
import { DashboardLayout } from './layout/dashboard-layout';
import { DashboardSidebar } from './layout/dashboard-sidebar';

export function Dashboard() {
  const tr = useCopy();

  const controller = useDashboard();
  const offline = useOfflineRegister(
    (!controller.identity.data ||
      controller.identity.data.role === 'cashier') &&
      !controller.identity.data?.changeRequired &&
      !isStaffAccessDenied(controller.identity.error)
      ? (controller.userId ?? undefined)
      : undefined,
  );
  const {
    founder,
    session,
    error,
    alert,
    setAlert,
    identity,
    allowed,
    loading,
    view,
    setView,
  } = controller;
  const offlineAccess =
    !founder &&
    session &&
    offline.disconnected &&
    !!offline.register &&
    !identity.data?.changeRequired &&
    !isStaffAccessDenied(identity.error);
  if (loading && !offlineAccess) return <StaffLoading />;
  if (session && identity.data?.changeRequired)
    return (
      <main className="staff-login">
        <h1>{tr('Choose your password.')}</h1>
        <p>
          {tr('Replace your temporary password before opening the dashboard.')}
        </p>
        <PasswordForm forced />
      </main>
    );
  if (!session || (!allowed && !offlineAccess))
    return <StaffLogin {...controller} />;
  return (
    <DashboardLayout
      founder={founder}
      view={view}
      onNavigate={setView}
      sidebar={({ mobileOpen, closeMobile }) => (
        <DashboardSidebar
          {...controller}
          mobileOpen={mobileOpen}
          closeMobile={closeMobile}
        />
      )}
      header={({ openMobile }) => (
        <DashboardHeader
          {...controller}
          counterConnection={offline.connection}
          openMobile={openMobile}
        />
      )}
      modal={<OrderDetailsModal {...controller} />}
    >
      {error && (
        <ErrorBanner
          className="mb-4"
          message={tr(error.replaceAll('_', ' '))}
        />
      )}
      {alert && (
        <NoticeBanner
          className="mb-4"
          tone="warning"
          action={
            <UIButton size="xs" tone="secondary" onClick={() => setAlert('')}>
              {tr('Dismiss')}
            </UIButton>
          }
        >
          {alert}
        </NoticeBanner>
      )}
      <DashboardContent controller={controller} offline={offline} />
    </DashboardLayout>
  );
}
