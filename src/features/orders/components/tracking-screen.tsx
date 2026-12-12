import { useState } from 'react';
import { Bell, Check, Coffee, QrCode, Share, Volume2, X } from 'lucide-react';
import { Dialog } from '@/components/ui/modal';
import { UIButton } from '@/components/ui/button';
import Link from '@/router';
import { preparationLabel, type PreparationStatus } from '../preparation';
import type { NotificationState } from '@/pages/order-tracking';

function CoffeeIllustration({ status }: { status: PreparationStatus }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 260 152"
      className="h-[clamp(106px,21dvh,152px)] w-full"
    >
      <circle cx="130" cy="77" r="61" fill="#efdeca" />
      <ellipse cx="130" cy="120" rx="75" ry="12" fill="#d8b69b" />
      <ellipse cx="130" cy="117" rx="69" ry="8" fill="#fff0dc" />
      {status === 'collected' ? (
        <g>
          <path d="M94 58h71l-10 57h-51z" fill="#c38b62" />
          <path d="M100 77h59l-4 22h-51z" fill="#741f28" />
          <path d="M97 50h64l7 11H91z" fill="#4b1519" />
          <path d="M129 93c-20-12-5-19 1-10 6-9 21-2 1 10z" fill="#fff0dc" />
        </g>
      ) : status === 'cancelled' ? (
        <g fill="none" stroke="#815e51" strokeWidth="4" strokeLinecap="round">
          <path d="M91 65h71l-12 47h-47zM160 71h13a11 11 0 0 1 0 22h-18M116 79l20 20m0-20-20 20" />
        </g>
      ) : (
        <g>
          <path
            d="M161 72h20a14 14 0 0 1 0 28h-24"
            fill="none"
            stroke="#741f28"
            strokeWidth="8"
          />
          <path
            d="M80 69h85l-5 19c-5 17-16 27-36 27s-32-10-38-27z"
            fill="#741f28"
          />
          <ellipse cx="123" cy="69" rx="43" ry="12" fill="#a9674d" />
          <ellipse cx="123" cy="70" rx="36" ry="8" fill="#d6a575" />
          <path d="M123 76c-23-12-7-16 0-8 7-8 23-4 0 8z" fill="#fff0dc" />
          {status === 'preparing' ? (
            <g
              className="motion-safe:animate-pulse"
              stroke="#a9785d"
              fill="none"
              strokeLinecap="round"
              strokeWidth="3"
            >
              <path d="M106 51c-12-12 11-12 0-24m18 22c-12-12 11-12 0-24m18 27c-12-12 11-12 0-24" />
            </g>
          ) : (
            <path
              d="M73 43h14m-7-7v14m96-9h18m-9-9v18M54 63h8m-4-4v8"
              fill="none"
              stroke="#9b7546"
              strokeWidth="3"
              strokeLinecap="round"
            />
          )}
        </g>
      )}
    </svg>
  );
}

const steps = [
  { status: 'preparing', icon: Coffee },
  { status: 'ready', icon: Bell },
  { status: 'collected', icon: Check },
] as const;

type Props = {
  orderLink?: string;
  arabic: boolean;
  logo: string;
  order?: {
    number: number | string;
    status: PreparationStatus;
    sound: boolean;
    push: boolean;
  };
  unavailable: boolean;
  connectionError: boolean;
  notice: NotificationState;
  sound: boolean;
  sheet: 'apple' | 'embedded' | null;
  onLanguage(): void;
  reconnect(): void;
  notify(): void;
  enableSound(): void;
  closeSheet(): void;
};

export function TrackingScreen({
  orderLink,
  arabic,
  logo,
  order,
  unavailable,
  connectionError,
  notice,
  sound,
  sheet,
  onLanguage,
  reconnect,
  notify,
  enableSound,
  closeSheet,
}: Props) {
  const [installHelp, setInstallHelp] = useState(false);
  const [copied, setCopied] = useState(false);
  const l = (en: string, ar: string) => (arabic ? ar : en);
  const stayOpen = l(
    'Sound works while this page is active.',
    'الصوت بيشتغل طول ما الصفحة مفتوحة قدامك.',
  );
  const messages = {
    preparing: [
      l('Your order is in the making!', 'طلبك في السكة!'),
      l(
        'Sit back, relax, and leave the rest to us.',
        'روق كده واستمتع بوقتك، وسيب الباقي علينا.',
      ),
    ],
    ready: [
      l('Your order is ready!', 'طلبك جاهز!'),
      l(
        'Come grab your order from the counter.',
        'يلا تعالى استلمه من الكاونتر.',
      ),
    ],
    collected: [
      l('Enjoy your order!', 'بالهنا والشفا!'),
      l('Thanks for stopping by. See you again soon!', 'نورتنا، ونستناك تاني.'),
    ],
    cancelled: [
      l('Your order was cancelled', 'طلبك اتلغى'),
      l(
        'Please check with the counter for help.',
        'اسألنا عند الكاونتر لو محتاج مساعدة.',
      ),
    ],
  };
  const feedback = {
    idle: '',
    loading: l('Setting up your alert…', 'بنشغّل التنبيه…'),
    background: l(
      'Background notifications are on.',
      'إشعارات الخلفية شغّالة.',
    ),
    foreground: l('Sound is on.', 'الصوت شغّال.') + ' ' + stayOpen,
    denied: l(
      'Notifications are blocked in your browser settings.',
      'الإشعارات مقفولة من إعدادات المتصفح.',
    ),
    home_screen: l(
      'Choose how you’d like to be notified.',
      'اختار طريقة التنبيه اللي تناسبك.',
    ),
    unsupported: l(
      'Keep this page open for live updates.',
      'خلّي الصفحة مفتوحة لمتابعة طلبك.',
    ),
    retry: l(
      'Couldn’t turn on notifications. You can try again.',
      'التنبيه مشتغلش. تقدر تحاول تاني.',
    ),
  }[notice];
  const active = steps.findIndex(({ status }) => status === order?.status);
  const dir = arabic ? 'rtl' : 'ltr';
  return (
    <main
      dir={dir}
      className="min-h-[100dvh] bg-bareeq-cream text-bareeq-burgundy"
      style={{
        padding:
          'max(12px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) max(18px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left))',
      }}
    >
      <div className="mx-auto w-full min-w-0 max-w-[420px]">
        <header className="mb-3 flex items-center justify-between border-b border-bareeq-burgundy/10 pb-2">
          <Link
            href="/"
            aria-label={l('Bareeq homepage', 'الصفحة الرئيسية لبريق')}
          >
            <img className="h-11 w-11 object-contain" src={logo} alt="Bareeq" />
          </Link>
          <UIButton tone="outline" size="sm" onClick={onLanguage}>
            {arabic ? 'English' : 'العربية'}
          </UIButton>
        </header>
        {unavailable ? (
          <p role="alert" className="py-10 text-center">
            {l(
              'This order link is unavailable. Please check with the counter.',
              'رابط الطلب مش متاح. اسألنا عند الكاونتر.',
            )}
          </p>
        ) : order ? (
          <>
            <section
              aria-live="polite"
              className="rounded-[28px] border border-bareeq-burgundy/10 bg-[#f8f0e4] px-3 pb-5 pt-4 text-center shadow-sm"
            >
              <p className="m-0 text-xs font-semibold uppercase tracking-wide text-[#805f50]">
                {l('Order No.', 'رقم الطلب')}
              </p>
              <p className="my-1 text-[clamp(2.75rem,13vw,4.35rem)] font-bold leading-none">
                <bdi>#{order.number}</bdi>
              </p>
              <CoffeeIllustration status={order.status} />
              <h1 className="mt-1 break-words text-[clamp(1.25rem,6.8vw,1.78rem)] font-bold leading-tight">
                {messages[order.status][0]}
              </h1>
              <p className="mx-auto mt-2 max-w-[30ch] text-sm leading-relaxed text-[#704e41]">
                {messages[order.status][1]}
              </p>
            </section>
            {active >= 0 ? (
              <ol className="relative my-4 grid list-none grid-cols-3 p-0 text-center before:absolute before:inset-x-[16.67%] before:top-[18px] before:h-px before:bg-[#c6a78f] before:content-['']">
                {steps.map(({ status, icon: Icon }, index) => (
                  <li
                    key={status}
                    aria-current={index === active ? 'step' : undefined}
                    className="relative min-w-0"
                  >
                    <span
                      className={
                        'mx-auto mb-1.5 grid size-9 place-items-center rounded-full border ' +
                        (index <= active
                          ? 'border-bareeq-burgundy bg-bareeq-burgundy text-white'
                          : 'border-[#c6a78f] bg-bareeq-cream text-[#765749]')
                      }
                    >
                      {index < active ? (
                        <Check size={16} aria-hidden />
                      ) : (
                        <Icon size={16} aria-hidden />
                      )}
                    </span>
                    <span
                      className={
                        'block px-0.5 text-[11px] leading-tight ' +
                        (index === active ? 'font-bold' : 'text-[#725347]')
                      }
                    >
                      {preparationLabel(status, arabic)}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="my-4 flex items-center justify-center gap-2 text-sm">
                <X size={16} aria-hidden />
                {preparationLabel('cancelled', arabic)}
              </p>
            )}
            {order.status === 'preparing' && (order.sound || order.push) && (
              <div className="grid gap-2">
                <UIButton
                  className="w-full min-h-12 !whitespace-normal"
                  size="lg"
                  onClick={notify}
                  loading={notice === 'loading'}
                  disabled={notice === 'background'}
                >
                  <Bell size={17} aria-hidden />
                  {notice === 'retry'
                    ? l('Retry notification setup', 'جرّب التنبيه تاني')
                    : notice === 'background'
                      ? l('Background alerts on', 'إشعارات الخلفية شغّالة')
                      : l("Notify me when it's ready", 'نبهني لما طلبي يجهز')}
                </UIButton>
                <p
                  role="status"
                  className="m-0 text-center text-xs leading-relaxed text-[#704e41]"
                >
                  {feedback}
                  {sound && (notice === 'denied' || notice === 'retry')
                    ? ' ' + stayOpen
                    : ''}
                </p>
              </div>
            )}
            {connectionError && (
              <p role="status" className="text-center text-xs">
                {l('Reconnecting…', 'بنعيد الاتصال…')}
              </p>
            )}
          </>
        ) : connectionError ? (
          <UIButton onClick={reconnect}>
            {l('Retry connection', 'إعادة الاتصال')}
          </UIButton>
        ) : (
          <p role="status" className="py-10 text-center">
            {l('Loading your order…', 'بنحمّل طلبك…')}
          </p>
        )}
        <div className="mt-5 flex justify-center md:hidden">
          <Link
            href="/scan"
            className="inline-flex min-h-10 items-center gap-2 rounded-full border border-bareeq-burgundy/20 bg-white/80 px-4 text-xs font-semibold text-bareeq-burgundy transition hover:bg-white"
          >
            <QrCode size={15} aria-hidden />
            {l('Scan another receipt', 'امسح كود طلب آخر')}
          </Link>
        </div>
      </div>
      <Dialog
        placement="sheet"
        size="md"
        direction={dir}
        open={!!sheet && order?.status === 'preparing'}
        onClose={() => {
          setInstallHelp(false);
          setCopied(false);
          closeSheet();
        }}
        title={l('How should we let you know?', 'تحب ننبهك إزاي؟')}
      >
        <div className="grid gap-3">
          {order?.sound && (
            <div className="grid gap-1">
              <UIButton
                tone="outline"
                className="w-full !whitespace-normal"
                loading={notice === 'loading'}
                onClick={enableSound}
              >
                <Volume2 size={17} aria-hidden />
                {l('Turn on sound', 'فعّل الصوت')}
              </UIButton>
              <p className="m-0 text-xs text-[#704e41]">{stayOpen}</p>
            </div>
          )}
          {sheet === 'apple' && order?.push ? (
            <>
              <UIButton
                className="w-full min-h-12 !whitespace-normal"
                aria-expanded={installHelp}
                onClick={() => setInstallHelp(!installHelp)}
              >
                <Share size={17} aria-hidden />
                {l(
                  'Get an alert even when you leave this page',
                  'استقبل إشعار حتى لو خرجت من الصفحة',
                )}
              </UIButton>
              {installHelp && (
                <div className="grid gap-2 text-sm text-[#704e41]">
                  <ol className="m-0 list-decimal space-y-1 ps-5">
                    <li>
                      {l(
                        'Open this order link in Safari.',
                        'افتح رابط الطلب ده في سفاري.',
                      )}
                    </li>
                    <li>
                      {l(
                        'If Bareeq is already on your Home Screen, skip this step. Otherwise, tap Share → Add to Home Screen.',
                        'لو بريق موجود على شاشتك الرئيسية، عدّي الخطوة دي. غير كده اضغط مشاركة ← إضافة إلى الشاشة الرئيسية.',
                      )}
                    </li>
                    <li>
                      {l(
                        'Copy this order link, open Bareeq, then choose Open order link and paste it.',
                        'انسخ رابط الطلب، وافتح بريق، واختار افتح رابط طلب والصق الرابط.',
                      )}
                    </li>
                  </ol>
                  {orderLink && (
                    <>
                      <UIButton
                        tone="outline"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(orderLink);
                            setCopied(true);
                          } catch {
                            // Manual copy remains available below.
                          }
                        }}
                      >
                        {l('Copy order link', 'انسخ رابط الطلب')}
                      </UIButton>
                      <input
                        readOnly
                        value={orderLink}
                        onFocus={(event) => event.currentTarget.select()}
                        aria-label={l('Order link to copy', 'رابط الطلب للنسخ')}
                        className="w-full min-w-0 rounded border p-2"
                        dir="ltr"
                      />
                      {copied && (
                        <span role="status">
                          {l('Order link copied.', 'تم نسخ رابط الطلب.')}
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="m-0 text-sm text-[#704e41]">
              {l(
                'For background alerts, open this order link in your phone’s browser.',
                'عشان تنبيهات الخلفية، افتح رابط الطلب في متصفح موبايلك.',
              )}
            </p>
          )}
        </div>
      </Dialog>
    </main>
  );
}
