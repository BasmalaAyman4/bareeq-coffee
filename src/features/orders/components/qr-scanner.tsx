import { useEffect, useRef, useState } from 'react';
import { Bell, Loader2, Timer, Zap } from 'lucide-react';
import site from '@/data/site.json';
import { useI18n } from '@/i18n/i18n-provider';
import { ScanQrIcon } from '@/layouts/storefront/mobile-navigation';
import {
  tokenFromOrderLink,
  getActiveTracking,
  trackingHref,
  updateActiveTracking,
} from '@/lib/active-tracking';
import Link, { basePath, navigate } from '@/router';
import { useQrCamera } from './use-qr-camera';

export function QrScanner() {
  const { isArabic, dir } = useI18n();
  const l = (en: string, ar: string) => (isArabic ? ar : en);
  const [scanFeedback, setScanFeedback] = useState('');
  const warningTimer = useRef<number | undefined>(undefined);
  const [recentOrders, setRecentOrders] = useState<
    ReturnType<typeof getActiveTracking>
  >([]);

  useEffect(() => {
    const sync = () => setRecentOrders(getActiveTracking());
    sync();
    window.addEventListener('bareeq:tracking', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.clearTimeout(warningTimer.current);
      window.removeEventListener('bareeq:tracking', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const [copied, setCopied] = useState(false);
  const {
    videoRef,
    status,
    torch,
    toggleTorch,
    start,
    retry,
    decoderStatus,
    decoderFailure,
    diagnostics,
  } = useQrCamera((text) => {
    const website = window.location.origin + basePath() + '/';
    const token =
      tokenFromOrderLink(text, website) ??
      tokenFromOrderLink(text, site.sourceUrl);
    if (!token) {
      setScanFeedback(
        l(
          'Scan the QR code on your Bareeq receipt.',
          'امسح كود QR الموجود على إيصال بريق.',
        ),
      );
      window.clearTimeout(warningTimer.current);
      warningTimer.current = window.setTimeout(() => setScanFeedback(''), 2200);
      return;
    }
    return () => {
      updateActiveTracking(token, true);
      navigate(trackingHref(token));
    };
  });

  const failure = status.kind === 'failed' ? status.failure : undefined;
  let message = '';
  if (failure?.phase === 'playback') {
    message = l(
      'The camera preview did not start. Try again.',
      'لم تبدأ معاينة الكاميرا. حاول مرة أخرى.',
    );
  } else if (failure) {
    switch (failure.name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        message = l(
          'Allow camera access in your browser settings, then try again.',
          'اسمح باستخدام الكاميرا من إعدادات المتصفح، ثم حاول مرة أخرى.',
        );
        break;
      case 'NotReadableError':
      case 'AbortError':
        message = l(
          'Close any other app using the camera, then try again.',
          'أغلق أي تطبيق يستخدم الكاميرا، ثم حاول مرة أخرى.',
        );
        break;
      case 'NotFoundError':
        message = l('No camera was found.', 'لم يتم العثور على كاميرا.');
        break;
      case 'OverconstrainedError':
        message = l(
          'The browser could not select a camera.',
          'لم يتمكن المتصفح من اختيار كاميرا.',
        );
        break;
      case 'InsecureContext':
        message = l(
          'Open the secure HTTPS version to use the camera.',
          'افتح النسخة الآمنة HTTPS لاستخدام الكاميرا.',
        );
        break;
      case 'NotSupportedError':
        message = l(
          'Open this page in Safari or Chrome to scan.',
          'افتح الصفحة في سفاري أو كروم للمسح.',
        );
        break;
      default:
        message = l(
          'The camera could not start. Try again.',
          'تعذر تشغيل الكاميرا. حاول مرة أخرى.',
        );
    }
  }

  const diagnosticText = JSON.stringify(
    { ...diagnostics, camera: status.kind, decoder: decoderStatus },
    null,
    2,
  );
  const showDiagnostics = Object.keys(diagnostics).length > 0;

  const features = [
    {
      icon: ScanQrIcon,
      label: l('Quick receipt scan', 'مسح سريع لكود الريسيت'),
    },
    {
      icon: Timer,
      label: l('Live order tracking', 'متابعة مباشرة لحالة الطلب'),
    },
    {
      icon: Bell,
      label: l('Ready notification', 'إشعار عند جاهزية الطلب'),
    },
  ];

  return (
    <section
      dir={dir}
      aria-labelledby="scan-page-title"
      className="mx-auto w-full max-w-[440px] px-4 pb-8 pt-2 sm:pt-4"
    >
      <header className="text-center">
        <h1
          id="scan-page-title"
          className="m-0 text-[1.75rem] font-bold leading-tight text-bareeq-burgundy"
        >
          {l('Track your order', 'تابع طلبك')}
        </h1>
        <p className="mx-auto mt-2 max-w-[33ch] text-[13.5px] leading-relaxed text-[#6b4f45]">
          {l(
            'Ordered from the counter? Scan the QR code on your receipt and follow your order status live.',
            'طلبت من الكاونتر؟ امسح الكود الموجود على الريسيت وتابع حالة طلبك لحظة بلحظة.',
          )}
        </p>
      </header>

      <div className="relative mt-5 aspect-[1/0.94] w-full overflow-hidden rounded-[28px] bg-[#241612] shadow-[0_14px_34px_rgba(75,21,25,0.13)]">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="h-full w-full object-cover"
        />

        {/* Edge vignette over live video */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_38%,rgba(16,9,7,0.58)_100%)]"
        />

        {status.kind === 'active' && torch.supported && (
          <div className="absolute inset-x-4 top-4 z-20">
            <button
              type="button"
              onClick={() => void toggleTorch()}

              aria-pressed={torch.on}
              aria-label={l('Toggle flash', 'تشغيل الفلاش')}
              className={
                'grid size-10 place-items-center rounded-full border border-solid backdrop-blur-sm transition ' +
                (torch.on
                  ? 'border-[#f4cf8d] bg-[#f4cf8d]/25 text-[#ffe8ba]'
                  : 'border-white/35 bg-black/35 text-white')
              }
            >
              <Zap size={18} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Viewfinder corner brackets & laser scan beam */}
        {status.kind === 'active' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 grid place-items-center"
          >
            <div className="relative h-[64%] w-[68%]">
              <span className="absolute left-0 top-0 h-11 w-11 rounded-tl-[16px] border-0 border-l-[3.5px] border-t-[3.5px] border-solid border-white/95 drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]" />
              <span className="absolute right-0 top-0 h-11 w-11 rounded-tr-[16px] border-0 border-r-[3.5px] border-t-[3.5px] border-solid border-white/95 drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]" />
              <span className="absolute bottom-0 left-0 h-11 w-11 rounded-bl-[16px] border-0 border-b-[3.5px] border-l-[3.5px] border-solid border-white/95 drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]" />
              <span className="absolute bottom-0 right-0 h-11 w-11 rounded-br-[16px] border-0 border-b-[3.5px] border-r-[3.5px] border-solid border-white/95 drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]" />

              <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center text-white">
                <span className="drop-shadow-[0_2px_8px_rgba(0,0,0,0.55)]">
                  <ScanQrIcon size={38} />
                </span>
                <div className="qr-scan-beam h-[2.5px] w-full rounded-full bg-gradient-to-r from-transparent via-[#ff6c7d] to-transparent shadow-[0_0_16px_rgba(255,95,115,0.9)]" />
                <p className="m-0 text-[13px] font-medium text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]">
                  {l(
                    'Point camera at the order QR code',
                    'وجّه الكاميرا ناحية كود الطلب',
                  )}
                </p>
              </div>
            </div>
          </div>
        )}

        {status.kind !== 'active' && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#241612]/60 px-6 text-center text-bareeq-ivory">
            {status.kind === 'starting' ? (
              <p role="status" className="flex items-center gap-2 text-sm">
                <Loader2
                  size={17}
                  className="motion-safe:animate-spin"
                  aria-hidden
                />
                {l('Starting camera…', 'جارٍ تشغيل الكاميرا…')}
              </p>
            ) : (
              <>
                {message && (
                  <p
                    role="status"
                    className="max-w-[28ch] text-sm !text-bareeq-ivory"
                  >
                    {message}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => (failure ? retry() : void start())}
                  className="min-h-10 rounded-full border-0 bg-bareeq-burgundy px-4 text-xs font-semibold text-bareeq-ivory"
                >
                  {failure
                    ? l('Try again', 'حاول مرة أخرى')
                    : l('Enable camera', 'تشغيل الكاميرا')}
                </button>
              </>
            )}
          </div>
        )}

        {decoderFailure && status.kind === 'active' && (
          <div className="absolute inset-x-3 bottom-3 z-20 flex flex-wrap items-center justify-center gap-2 rounded-xl bg-bareeq-espresso/90 px-3 py-2 text-center">
            <p role="status" className="!m-0 text-xs !text-bareeq-ivory">
              {l('QR reading paused.', 'توقفت قراءة الكود.')}
            </p>
            <button
              type="button"
              onClick={retry}
              className="min-h-9 rounded-full border-0 bg-bareeq-burgundy px-3 text-xs font-semibold !text-bareeq-ivory"
            >
              {l('Try again', 'حاول مرة أخرى')}
            </button>
          </div>
        )}

        {/* Non-blocking scan warning */}
        {scanFeedback && (
          <div
            role="status"
            className="absolute inset-x-4 bottom-3 z-20 rounded-xl bg-[#4b1519]/95 px-3 py-2 text-center text-xs font-medium text-[#fff9f1] shadow-md"
          >
            {scanFeedback}
          </div>
        )}
      </div>

      {/* 3-Column Feature Strip */}
      <div className="mt-5 grid grid-cols-3 text-center">
        {features.map(({ icon: Icon, label }) => (
          <div
            key={label}
            className="flex flex-col items-center gap-1.5 border-0 border-e border-solid border-[#e7d6cd] px-2 py-1 last:border-e-0"
          >
            <span className="text-bareeq-burgundy">
              <Icon size={22} />
            </span>
            <span className="text-[11.5px] font-medium leading-snug text-[#5b3d33]">
              {label}
            </span>
          </div>
        ))}
      </div>

      {recentOrders.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {recentOrders.map((item) => (
            <Link
              key={item.token}
              href={trackingHref(item.token)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-solid border-bareeq-burgundy/20 bg-[#f8f0e4] px-3 text-xs font-medium text-bareeq-burgundy transition hover:bg-[#f0e2cf]"
            >
              <Bell size={13} aria-hidden="true" />
              {item.number
                ? l(
                    `Resume order #${item.number}`,
                    `متابعة طلب #${item.number}`,
                  )
                : l('Resume active order', 'متابعة الطلب النشط')}
            </Link>
          ))}
        </div>
      )}
      {showDiagnostics && (
        <aside className="mt-4 rounded-xl border border-solid border-bareeq-blush p-3 text-sm">
          <button
            type="button"
            className="button outline text-xs"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(diagnosticText);
                setCopied(true);
              } catch {
                document.getElementById('scanner-diagnostics')?.focus();
                const field = document.getElementById(
                  'scanner-diagnostics',
                ) as HTMLTextAreaElement | null;
                field?.select();
              }
            }}
          >
            {copied
              ? l('Copied', 'تم النسخ')
              : l('Copy Diagnostics', 'نسخ التشخيص')}
          </button>
          <textarea
            id="scanner-diagnostics"
            readOnly
            dir="ltr"
            rows={10}
            value={diagnosticText}
            aria-label={l('Scanner diagnostics', 'تشخيص الماسح')}
            className="mt-2 w-full text-xs"
          />
        </aside>
      )}
    </section>
  );
}
