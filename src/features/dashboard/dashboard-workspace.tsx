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

export function Dashboard({ roleHint = null }: { roleHint?: boolean | null }) {
  const tr = useCopy();

  const controller = useDashboard(roleHint);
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
  if (loading) return <StaffLoading founder={founder} />;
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
  if (!session || !allowed) return <StaffLogin {...controller} />;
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
        <DashboardHeader {...controller} openMobile={openMobile} />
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
      <DashboardContent controller={controller} />
    </DashboardLayout>
  );
}
