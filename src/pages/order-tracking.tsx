import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UIButton } from '@/components/ui/button';
import { useI18n } from '@/i18n/i18n-provider';
import { supabase } from '@/lib/supabase';
import { api } from '@/services/api';
import { trackingRoute } from '@/lib/tracking-route';
import { orderPushCapability } from '@/lib/order-notification-capability';
import {
  preparationLabel,
  type PreparationStatus,
} from '@/features/orders/preparation';

type Tracking = {
  number: number | string;
  branch: string;
  status: PreparationStatus;
  sound: boolean;
  push: boolean;
  publicKey?: string;
};

export function OrderTracking() {
  const { isArabic, setLanguage } = useI18n();
  const l = (en: string, ar: string) => (isArabic ? ar : en);
  const [token, setToken] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [sound, setSound] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [backgroundOrder, setBackgroundOrder] = useState<string | null>(null);
  const notificationRequest = useRef(false);
  const backgroundEnabled = !!token && backgroundOrder === token;
  const [alert, setAlert] = useState('');
  const audio = useRef<AudioContext | null>(null);
  const alerted = useRef('');
  const valid = token !== null && /^[a-f0-9]{64}$/.test(token);
  const query = useQuery({
    queryKey: ['public-order-tracking', token],
    enabled: valid,
    queryFn: () => api<Tracking>('buzzer_track', { token }),
    retry: false,
    refetchInterval: (state) => {
      const status = state.state.data?.status;
      return status === 'collected' ||
        status === 'cancelled' ||
        (state.state.error as { code?: string } | null)?.code === 'NOT_FOUND'
        ? false
        : live
          ? 20000
          : 6500;
    },
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
  const { refetch, data } = query;
  const trackingEnded =
    data?.status === 'collected' ||
    data?.status === 'cancelled' ||
    (query.error as { code?: string } | null)?.code === 'NOT_FOUND';
  useEffect(() => {
    document.title = isArabic
      ? 'تابع حالة طلبك | بريق'
      : 'Track your order | Bareeq';
  }, [isArabic]);
  useEffect(() => {
    const change = () => {
      setToken(trackingRoute(location.pathname)?.[2] ?? location.hash.slice(1));
      setAlert('');
    };
    change();
    window.addEventListener('hashchange', change);
    window.addEventListener('popstate', change);
    return () => {
      window.removeEventListener('hashchange', change);
      window.removeEventListener('popstate', change);
    };
  }, []);
  useEffect(() => {
    if (!valid || trackingEnded || !crypto.subtle) return;
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | undefined;
    let lastHint = 0;
    void crypto.subtle
      .digest('SHA-256', new TextEncoder().encode(token + ':signal'))
      .then((digest) => {
        if (cancelled) return;
        const topic = Array.from(new Uint8Array(digest), (byte) =>
          byte.toString(16).padStart(2, '0'),
        ).join('');
        channel = supabase
          .channel('buzzer:' + topic)
          .on('broadcast', { event: 'changed' }, () => {
            if (Date.now() - lastHint < 500) return;
            lastHint = Date.now();
            void refetch({ cancelRefetch: false });
          })
          .subscribe((state) => {
            if (cancelled) return;
            setLive(state === 'SUBSCRIBED');
            if (state === 'SUBSCRIBED') void refetch({ cancelRefetch: false });
          });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
      setLive(false);
    };
  }, [token, valid, trackingEnded, refetch]);
  useEffect(
    () => () => {
      if (audio.current) void audio.current.close();
      audio.current = null;
    },
    [],
  );
  useEffect(() => {
    const context = audio.current;
    if (
      !token ||
      data?.status !== 'ready' ||
      !data.sound ||
      !sound ||
      backgroundEnabled ||
      context?.state !== 'running' ||
      alerted.current === token
    )
      return;
    alerted.current = token;
    try {
      if (sessionStorage.getItem('pickup-sound:' + token)) return;
      sessionStorage.setItem('pickup-sound:' + token, '1');
    } catch {
      /* Sound still works with storage blocked. */
    }
    const tone = context.createOscillator();
    const volume = context.createGain();
    const time = context.currentTime;
    tone.connect(volume).connect(context.destination);
    tone.frequency.setValueAtTime(660, time);
    tone.frequency.setValueAtTime(880, time + 0.18);
    volume.gain.setValueAtTime(0.12, time);
    volume.gain.exponentialRampToValueAtTime(0.001, time + 0.55);
    tone.start(time);
    tone.stop(time + 0.55);
    navigator.vibrate?.(150);
  }, [data, sound, token, backgroundEnabled]);

  const siteBase =
    typeof location === 'undefined'
      ? ''
      : (trackingRoute(location.pathname)?.[1] ?? '');
  async function enableNotifications() {
    if (!token || notificationRequest.current || backgroundEnabled) return;
    notificationRequest.current = true;
    setPushBusy(true);

    const enableSound = async () => {
      if (!data?.sound) return false;
      try {
        audio.current ??= new AudioContext();
        await audio.current.resume();
        const enabled = audio.current.state === 'running';
        setSound(enabled);
        return enabled;
      } catch {
        return false;
      }
    };
    const soundEnabled = enableSound();
    const capability = orderPushCapability({
      secure: window.isSecureContext,
      pushApis:
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window,
      appleMobile:
        /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
      standalone:
        matchMedia('(display-mode: standalone)').matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true,
      embedded: /Instagram|FBAN|FBAV|; wv\)|Line\//i.test(navigator.userAgent),
    });
    const publicKey = data?.publicKey;
    let guidance = '';
    try {
      if (data?.push && publicKey && capability === 'background') {
        const permission =
          Notification.permission === 'default'
            ? await Notification.requestPermission()
            : Notification.permission;
        if (permission === 'granted') {
          await navigator.serviceWorker.register(siteBase + '/sw.js', {
            scope: siteBase + '/',
          });
          let timer: ReturnType<typeof setTimeout> | undefined;
          const active = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new Error('PUSH_WORKER_TIMEOUT')),
                8000,
              );
            }),
          ]).finally(() => clearTimeout(timer));
          const base64 = publicKey.replace(/-/g, '+').replace(/_/g, '/');
          const key = Uint8Array.from(
            atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')),
            (char) => char.charCodeAt(0),
          );
          const subscription =
            (await active.pushManager.getSubscription()) ??
            (await active.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: key,
            }));
          await api('buzzer_subscribe', {
            token,
            subscription: subscription.toJSON(),
            language: isArabic ? 'ar' : 'en',
          });
          setBackgroundOrder(token);
          setAlert(
            l(
              'Background alerts are on. Check your phone’s notification settings if alerts are muted.',
              'تم تفعيل الإشعارات في الخلفية. لو الإشعار صامت، راجع إعدادات التنبيهات على موبايلك.',
            ),
          );
          return;
        }
        guidance = l(
          'To get background alerts, allow notifications in your browser settings.',
          'عشان تستقبل الإشعارات في الخلفية، اسمح بالتنبيهات من إعدادات المتصفح.',
        );
      } else if (data?.push && publicKey && capability === 'home_screen') {
        guidance = l(
          'For background alerts, add this page to your Home Screen, then open it from there.',
          'عشان تستقبل الإشعار في الخلفية، أضف الصفحة للشاشة الرئيسية وافتحها من هناك.',
        );
      } else if (data?.push && publicKey && capability === 'open_browser') {
        guidance = l(
          'For background alerts, open this link in your phone’s browser.',
          'عشان تستقبل الإشعار في الخلفية، افتح الرابط في متصفح موبايلك.',
        );
      }
    } catch {
      guidance = l(
        'Background alerts could not be turned on.',
        'تعذّر تشغيل الإشعارات في الخلفية.',
      );
    } finally {
      notificationRequest.current = false;
      setPushBusy(false);
    }
    const foreground = await soundEnabled;
    setAlert(
      [
        guidance,
        foreground
          ? l(
              'Sound is on while this page is open.',
              'الصوت شغّال طول ما الصفحة مفتوحة.',
            )
          : l(
              'Keep this page open to see when your order is ready.',
              'خلّي الصفحة مفتوحة عشان تعرف لما طلبك يجهز.',
            ),
      ]
        .filter(Boolean)
        .join(' '),
    );
  }

  const messages = {
    preparing: [
      l('Your order is being prepared.', 'بنحضر طلبك بكل حب'),
      l(
        'Relax and enjoy your time while we prepare your order.',
        'استمتع بوقتك، وتابع حالة طلبك من هنا.',
      ),
    ],
    ready: [
      l('Your order is ready!', 'طلبك جاهز!'),
      l(
        'Please collect your order from the counter. Enjoy!',
        'تفضل باستلام طلبك من الكاونتر. بالهنا!',
      ),
    ],
    collected: [
      l('Your order has been collected.', 'تم تسليم طلبك'),
      l('Thank you for visiting Bareeq.', 'شكرًا لزيارتك بريق.'),
    ],
    cancelled: [
      l('Your order was cancelled.', 'تم إلغاء طلبك'),
      l(
        'Please contact the counter for help.',
        'يرجى التواصل مع الكاونتر للمساعدة.',
      ),
    ],
  };
  const unavailable =
    (token !== null && !valid) ||
    (query.error as { code?: string } | null)?.code === 'NOT_FOUND';
  const steps = ['preparing', 'ready', 'collected'] as const;
  return (
    <main
      dir={isArabic ? 'rtl' : 'ltr'}
      className="grid min-h-screen place-items-center bg-bareeq-cream p-4 text-bareeq-burgundy"
    >
      <section className="w-full max-w-lg rounded-2xl border bg-white p-5 text-center shadow-sm sm:p-8">
        <div className="flex justify-end">
          <UIButton
            tone="secondary"
            onClick={() => setLanguage(isArabic ? 'en' : 'ar')}
          >
            {isArabic ? 'English' : 'العربية'}
          </UIButton>
        </div>
        <img
          className="mx-auto mb-4 h-24 w-24 object-contain"
          src={[siteBase, 'assets', 'bareeq-logo.png'].join('/')}
          alt="Bareeq"
        />
        {unavailable ? (
          <p role="alert">
            {l(
              'This tracking link is invalid, expired, or unavailable. Please check with the counter.',
              'رابط المتابعة غير صالح أو منتهي. يرجى مراجعة الكاونتر.',
            )}
          </p>
        ) : data ? (
          <>
            <p>{data.branch}</p>
            <p className="my-3 text-4xl font-bold">
              <bdi>#{data.number}</bdi>
            </p>
            <div
              aria-live="polite"
              className={
                data.status === 'ready'
                  ? 'rounded-xl bg-green-100 p-4 text-green-900'
                  : 'p-4'
              }
            >
              <h1 className="text-2xl font-bold">{messages[data.status][0]}</h1>
              <p className="mt-2">{messages[data.status][1]}</p>
            </div>
            {data.status !== 'cancelled' && (
              <ol className="my-4 grid grid-cols-3 gap-2 text-sm">
                {steps.map((step, index) => (
                  <li
                    key={step}
                    aria-current={step === data.status ? 'step' : undefined}
                    className={`border-t-4 pt-2 ${index <= steps.indexOf(data.status as (typeof steps)[number]) ? 'border-current font-semibold' : 'border-transparent opacity-60'}`}
                  >
                    {preparationLabel(step, isArabic)}
                  </li>
                ))}
              </ol>
            )}
            {data.status === 'preparing' && (
              <div className="grid gap-2">
                <span
                  aria-hidden
                  className="motion-safe:animate-pulse text-2xl"
                >
                  ☕
                </span>
                {(data.sound || data.push) && (
                  <UIButton
                    onClick={enableNotifications}
                    loading={pushBusy}
                    disabled={pushBusy || backgroundEnabled}
                    aria-pressed={backgroundEnabled}
                  >
                    {backgroundEnabled
                      ? l('Background alerts on', 'إشعارات الخلفية شغّالة')
                      : l("Notify me when it's ready", 'نبهني لما طلبي يجهز')}
                  </UIButton>
                )}
              </div>
            )}
          </>
        ) : query.isError ? (
          <UIButton onClick={() => void refetch()}>
            {l('Retry connection', 'إعادة الاتصال')}
          </UIButton>
        ) : (
          <p role="status">{l('Loading your order…', 'جارٍ تحميل طلبك…')}</p>
        )}
        {!unavailable && data && query.isError && (
          <p role="status">
            {l(
              'Connection interrupted. Reconnecting…',
              'انقطع الاتصال. جارٍ إعادة الاتصال…',
            )}
          </p>
        )}
        {alert && (
          <p className="mt-3 text-sm" role="status">
            {alert}
          </p>
        )}
      </section>
    </main>
  );
}
