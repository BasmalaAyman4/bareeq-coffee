import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UIButton } from '@/components/ui/button';
import { useI18n } from '@/i18n/i18n-provider';
import { supabase } from '@/lib/supabase';
import { api } from '@/services/api';
import { trackingRoute } from '@/lib/tracking-route';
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
  }, [data, sound, token]);

  const siteBase =
    typeof location === 'undefined'
      ? ''
      : (trackingRoute(location.pathname)?.[1] ?? '');
  const supportsPush =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
  async function enablePush() {
    const publicKey = data?.publicKey;
    if (!publicKey || pushBusy) return;
    setPushBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setAlert(
          l(
            'Notifications were blocked. Keep this page open for live updates.',
            'الإشعارات محظورة. أبقِ هذه الصفحة مفتوحة لمتابعة طلبك.',
          ),
        );
        return;
      }
      const registration = await navigator.serviceWorker.register(
        siteBase + '/sw.js',
        { scope: siteBase + '/' },
      );
      const active = registration.active
        ? registration
        : await navigator.serviceWorker.ready;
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
      setAlert(
        l(
          'Background alert enabled. Delivery follows your device notification settings.',
          'تم تفعيل إشعار الخلفية. يخضع وصوله لإعدادات الإشعارات على جهازك.',
        ),
      );
    } catch {
      setAlert(
        l(
          'Could not enable the background alert. Keep this page open.',
          'تعذّر تفعيل إشعار الخلفية. أبقِ هذه الصفحة مفتوحة.',
        ),
      );
    } finally {
      setPushBusy(false);
    }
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
                {data.sound && (
                  <UIButton
                    tone="secondary"
                    disabled={sound}
                    onClick={async () => {
                      try {
                        audio.current ??= new AudioContext();
                        await audio.current.resume();
                        setSound(audio.current.state === 'running');
                      } catch {
                        setAlert(
                          l(
                            'Sound is unavailable on this device.',
                            'الصوت غير متاح على هذا الجهاز.',
                          ),
                        );
                      }
                    }}
                  >
                    {sound
                      ? l('Sound enabled', 'الصوت مفعّل')
                      : l(
                          'Enable sound on this page',
                          'فعّل الصوت في هذه الصفحة',
                        )}
                  </UIButton>
                )}
                {data.push && data.publicKey && supportsPush && (
                  <UIButton onClick={enablePush} disabled={pushBusy}>
                    {l('Enable background notification', 'فعّل إشعار الخلفية')}
                  </UIButton>
                )}
                <p className="text-sm opacity-75">
                  {l(
                    'Keep this page open if background notifications are unavailable. On iPhone, push requires opening the site from the Home Screen.',
                    'أبقِ الصفحة مفتوحة إذا تعذّرت إشعارات الخلفية. على آيفون، يلزم فتح الموقع من الشاشة الرئيسية لتلقّي الإشعارات.',
                  )}
                </p>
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
