import { useCopy, useI18n } from '@/i18n/i18n-provider';
import type { DashboardController } from '../hooks/use-dashboard';
import { LanguageToggle } from '@/components/ui/language-toggle';
import { UIButton } from '@/components/ui/button';
import { AppIcon } from '@/components/ui/icon';
import { NoticeBanner } from '@/components/ui/feedback';
import { BrandAvatar, BrandWordmark } from '@/components/brand';
import { supabase } from '@/lib/supabase';
import Link from '@/router';
import type { BackendConnection } from '@/features/counter/offline/connectivity';
import { CounterConnection } from '@/features/counter/offline/counter-connection';

export function DashboardHeader({
  founder,
  pushReady,
  enabling,
  enableAlerts,
  run,
  client,
  connection,
  permittedOrders,
  setView,
  openMobile,
  counterConnection,
}: DashboardController & {
  openMobile?: () => void;
  counterConnection: BackendConnection;
}) {
  const tr = useCopy();
  const { t, isArabic } = useI18n();
  const label = (ar: string, en: string) => (isArabic ? ar : en);

  if (!founder) {
    return (
      <>
        <header className="dashboard-topbar">
          <Link href="/" aria-label={tr('Bareeq')}>
            <img src="/assets/bareeq-logo.png" alt={tr('Bareeq')} />
          </Link>
          <div className="dashboard-topbar-actions">
            <CounterConnection isArabic={isArabic} status={counterConnection} />
            <LanguageToggle />
            <UIButton
              tone="secondary"
              leadingIcon="logOut"
              onClick={() =>
                run(async () => {
                  await supabase.auth.signOut();
                  client.clear();
                })
              }
            >
              {t('signOut')}
            </UIButton>
          </div>
        </header>
        {!pushReady && (
          <div className="dashboard-permission" role="status">
            <span>
              {label(
                'اسمحي بالإشعارات لاستقبال الطلبات والموبايل مقفول.',
                'Allow notifications to receive orders while the app is closed.',
              )}
            </span>
            <UIButton
              tone="secondary"
              disabled={enabling}
              onClick={enableAlerts}
            >
              {enabling
                ? t('loading')
                : label('تفعيل الإشعارات', 'Enable notifications')}
            </UIButton>
          </div>
        )}
        {connection !== 'Live updates connected' && (
          <p role="status" className="small-note">
            {label('جاري إعادة الاتصال بالطلبات…', 'Reconnecting to orders…')}
          </p>
        )}
      </>
    );
  }

  const pendingPayments = (permittedOrders ?? []).filter(
    (o) => o.status === 'awaiting_payment_verification',
  ).length;

  return (
    <div className="sticky top-0 z-30 border-b border-[#E7DFD8] bg-[#FAF7F4]/95 backdrop-blur-md">
      <header className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-3.5 py-3 sm:px-6 lg:px-8">
        {/* Left/Start: mobile hamburger + desktop brand pill */}
        <div className="flex items-center gap-2.5">
          {openMobile && (
            <UIButton
              tone="secondary"
              size="icon"
              leadingIcon="hamburger"
              onClick={openMobile}
              aria-label={label('فتح القائمة', 'Open menu')}
              className="lg:hidden"
            />
          )}
          <Link
            href="/"
            className="hidden items-center gap-2.5 rounded-xl border border-solid border-[#DDD3CA] bg-white px-3.5 py-2 text-xs font-bold text-[#2E1E1B] shadow-[0_1px_2px_rgba(33,22,19,0.04)] no-underline transition hover:border-[#741F28]/45 lg:inline-flex"
            aria-label={tr('Bareeq')}
          >
            <AppIcon name="store" size={15} className="text-[#741F28]" />
            <span>{label('بريق كافيه', 'Bareeq Coffee')}</span>
          </Link>
        </div>

        {/* Center: Mobile Wordmark */}
        <div className="lg:hidden">
          <BrandWordmark
            name="bareeq"
            subtitle={label('لوحة المؤسس', 'Founder Dashboard')}
            className="text-center"
          />
        </div>

        {/* Right/End: Actions */}
        <div className="flex items-center gap-2">
          <div className="relative">
            <UIButton
              tone="secondary"
              size="icon"
              leadingIcon="bell"
              onClick={() =>
                setView(pendingPayments > 0 ? 'payments' : 'orders')
              }
              aria-label={label('الإشعارات', 'Notifications')}
              title={
                pendingPayments > 0
                  ? label(
                      `${pendingPayments} مدفوعات بانتظار التحقق`,
                      `${pendingPayments} payments awaiting verification`,
                    )
                  : label('التنبيهات', 'Alerts')
              }
              className="size-10"
            />
            {pendingPayments > 0 && (
              <span
                className="pointer-events-none absolute end-2 top-2 size-2 rounded-full bg-[#B42318] ring-2 ring-white"
                aria-hidden="true"
              />
            )}
          </div>

          <LanguageToggle compact className="sm:hidden" />
          <LanguageToggle className="hidden sm:inline-flex" />

          <UIButton
            tone="secondary"
            size="sm"
            leadingIcon="logOut"
            className="hidden h-10 px-3.5 sm:inline-flex"
            onClick={() =>
              run(async () => {
                await supabase.auth.signOut();
                client.clear();
              })
            }
          >
            {t('signOut')}
          </UIButton>

          <BrandAvatar size="md" className="hidden sm:inline-flex" />
        </div>
      </header>

      {(!pushReady || connection !== 'Live updates connected') && (
        <div className="mx-auto grid max-w-[1440px] gap-2 px-3.5 pb-3 sm:px-6 lg:px-8">
          {!pushReady && (
            <NoticeBanner
              tone="brand"
              icon="bell"
              action={
                <UIButton
                  size="xs"
                  tone="primary"
                  disabled={enabling}
                  onClick={enableAlerts}
                >
                  {enabling
                    ? t('loading')
                    : label('تفعيل الإشعارات', 'Enable notifications')}
                </UIButton>
              }
            >
              {label(
                'اسمحي بالإشعارات لاستقبال تنبيهات الطلبات والمدفوعات.',
                'Allow notifications to receive live order and payment alerts.',
              )}
            </NoticeBanner>
          )}
          {connection !== 'Live updates connected' && (
            <NoticeBanner tone="warning" icon="refresh">
              {label(
                'جاري إعادة الاتصال بالتحديثات المباشرة للطلبات…',
                'Reconnecting to live order updates…',
              )}
            </NoticeBanner>
          )}
        </div>
      )}
    </div>
  );
}
