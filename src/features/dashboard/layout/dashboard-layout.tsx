import { useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { AppIcon, type AppIconName } from '@/components/ui/icon';
import { useI18n } from '@/i18n/i18n-provider';

type DashboardLayoutProps = {
  sidebar: (props: {
    mobileOpen: boolean;
    closeMobile: () => void;
  }) => ReactNode;
  header: (props: { openMobile: () => void }) => ReactNode;
  children: ReactNode;
  modal?: ReactNode;
  founder?: boolean;
  view?: string;
  onNavigate?: (view: string) => void;
};

export function DashboardLayout({
  sidebar,
  header,
  children,
  modal,
  founder,
  view,
  onNavigate,
}: DashboardLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isArabic } = useI18n();

  const bottomTabs: { id: string; label: string; icon: AppIconName }[] = [
    {
      id: 'overview',
      label: isArabic ? 'نظرة عامة' : 'Overview',
      icon: 'overview',
    },
    {
      id: 'orders',
      label: isArabic ? 'الطلبات' : 'Orders',
      icon: 'orders',
    },
    {
      id: 'inventory',
      label: isArabic ? 'المخزون' : 'Inventory',
      icon: 'inventory',
    },
    {
      id: 'reports',
      label: isArabic ? 'التقارير' : 'Reports',
      icon: 'reports',
    },
  ];

  const closeMobile = () => setMobileOpen(false);
  return (
    <div
      className={
        founder
          ? 'founder-ui min-h-screen bg-[#FAF7F4] text-[#211613] lg:grid lg:grid-cols-[256px_minmax(0,1fr)]'
          : 'dashboard-shell dashboard-cashier'
      }
    >
      {!founder && sidebar({ mobileOpen, closeMobile })}
      {founder && (
        <aside className="hidden border-e border-[#E7DFD8] bg-[#F5F3F1] lg:sticky lg:top-0 lg:block lg:h-dvh lg:overflow-y-auto">
          {sidebar({ mobileOpen, closeMobile })}
        </aside>
      )}

      {/* Mobile slide-over drawer */}
      {founder && mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-[#211613]/45 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="h-full w-[min(84vw,290px)] overflow-y-auto border-e border-[#E7DFD8] bg-[#F5F3F1] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebar({
              mobileOpen: true,
              closeMobile,
            })}
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className={founder ? 'flex min-w-0 flex-col' : 'dashboard-main'}>
        {header({ openMobile: () => setMobileOpen(true) })}
        {founder ? (
          <main className="mx-auto w-full max-w-[1440px] flex-1 px-3.5 pb-24 pt-4 sm:px-6 lg:px-8 lg:pb-10 lg:pt-6">
            {children}
          </main>
        ) : (
          children
        )}
      </div>

      {/* Mobile sticky bottom navigation */}
      {founder && (
        <nav
          aria-label={isArabic ? 'التنقل السريع' : 'Quick navigation'}
          className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[#E7DFD8] bg-white/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md lg:hidden"
        >
          {bottomTabs.map((tab) => {
            const active = view === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  onNavigate?.(tab.id);
                  setMobileOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-0 bg-transparent py-1.5 text-[11px] font-semibold transition',
                  active
                    ? 'bg-[#F7ECE9] text-[#741F28]'
                    : 'text-[#6D5F59] hover:text-[#741F28]',
                )}
              >
                <AppIcon name={tab.icon} size={18} />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-0 bg-transparent py-1.5 text-[11px] font-semibold text-[#6D5F59] transition hover:text-[#741F28]"
          >
            <AppIcon name="hamburger" size={18} />
            <span className="truncate">{isArabic ? 'المزيد' : 'More'}</span>
          </button>
        </nav>
      )}

      {modal}
    </div>
  );
}
