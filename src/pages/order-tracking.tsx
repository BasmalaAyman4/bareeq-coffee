import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TrackingScreen } from '@/features/orders/components/tracking-screen';
import { subscribeOrderPush, withNotificationTimeout } from '@/lib/order-push';
import { useI18n } from '@/i18n/i18n-provider';
import { supabase } from '@/lib/supabase';
import { api } from '@/services/api';
import { trackingRoute } from '@/lib/tracking-route';
import {
  normalizeOrderNumberInput,
  rememberOrderNumber,
  trackingHref,
  updateActiveTracking,
} from '@/lib/active-tracking';
import { orderPushCapability } from '@/lib/order-notification-capability';
import { type PreparationStatus } from '@/features/orders/preparation';

export type NotificationState =
  | 'idle'
  | 'loading'
  | 'background'
  | 'foreground'
  | 'denied'
  | 'home_screen'
  | 'unsupported'
  | 'retry';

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
  const [token, setToken] = useState<string | null>(null);
  const [manualNumber, setManualNumber] = useState<string | null>(null);
  const [routeReady, setRouteReady] = useState(false);
  const [live, setLive] = useState(false);
  const [sound, setSound] = useState(false);
  const [notice, setNotice] = useState<NotificationState>('idle');
  const [sheet, setSheet] = useState<'apple' | 'embedded' | null>(null);
  const [backgroundOrder, setBackgroundOrder] = useState<string | null>(null);
  const notificationRequest = useRef(false);
  const backgroundEnabled = !!token && backgroundOrder === token;

  const audio = useRef<AudioContext | null>(null);
  const alerted = useRef('');
  const validToken = token !== null && /^[a-f0-9]{64}$/.test(token);
  const validNumber =
    manualNumber !== null && /^[0-9]{1,12}$/.test(manualNumber);
  const activeKey = validToken
    ? token
    : validNumber
      ? `number:${manualNumber}`
      : null;
  const query = useQuery({
    queryKey: ['public-order-tracking', activeKey],
    enabled: validToken || validNumber,
    queryFn: () =>
      validToken
        ? api<Tracking>('buzzer_track', { token })
        : api<Tracking>('buzzer_track_number', { number: manualNumber }),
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
  const invalidLink =
    (query.error as { code?: string } | null)?.code === 'NOT_FOUND';
  useEffect(() => {
    if (!token || !validToken) return;
    if (
      invalidLink ||
      data?.status === 'collected' ||
      data?.status === 'cancelled'
    ) {
      updateActiveTracking(token, false);
    } else if (data?.status === 'preparing' || data?.status === 'ready') {
      updateActiveTracking(token, true);
      if (data.number !== undefined) rememberOrderNumber(token, data.number);
    }
  }, [token, validToken, data?.status, data?.number, invalidLink]);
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
      const pathToken = trackingRoute(location.pathname)?.[2];
      const hash = location.hash.slice(1);
      if (pathToken) {
        setToken(pathToken);
        setManualNumber(null);
      } else if (hash.startsWith('number=')) {
        const parsed = normalizeOrderNumberInput(
          decodeURIComponent(hash.slice('number='.length)),
        );
        setToken(null);
        setManualNumber(parsed ?? '');
      } else {
        setToken(hash);
        setManualNumber(null);
      }
      setNotice('idle');
      setSheet(null);
      setRouteReady(true);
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
    if (!validToken || !token || trackingEnded || !crypto.subtle) return;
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
  }, [token, validToken, trackingEnded, refetch]);
  useEffect(
    () => () => {
      if (audio.current) void audio.current.close().catch(() => {});
      audio.current = null;
    },
    [],
  );
  useEffect(() => {
    const context = audio.current;
    if (
      !activeKey ||
      data?.status !== 'ready' ||
      !data.sound ||
      !sound ||
      backgroundEnabled ||
      context?.state !== 'running' ||
      alerted.current === activeKey
    )
      return;
    alerted.current = activeKey;
    try {
      if (sessionStorage.getItem('pickup-sound:' + activeKey)) return;
      sessionStorage.setItem('pickup-sound:' + activeKey, '1');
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
  }, [data, sound, activeKey, backgroundEnabled]);

  const siteBase =
    typeof location === 'undefined'
      ? ''
      : (trackingRoute(location.pathname)?.[1] ?? '');
  async function enableSound() {
    if (!data?.sound) return false;
    try {
      const Audio =
        window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Audio) return false;
      audio.current ??= new Audio();
      await withNotificationTimeout(audio.current.resume(), 2500);
      const enabled = audio.current.state === 'running';
      setSound(enabled);
      return enabled;
    } catch {
      return false;
    }
  }

  async function requestAlert(soundOnly = false) {
    if (!activeKey || notificationRequest.current || backgroundEnabled) return;
    notificationRequest.current = true;
    setNotice('loading');
    let next: NotificationState = 'retry';
    try {
      if (soundOnly || !validToken || !token) {
        next = (await enableSound()) ? 'foreground' : 'retry';
        setSheet(null);
        return;
      }
      const appleMobile =
        /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      const capability = orderPushCapability({
        secure: window.isSecureContext,
        pushApis:
          'serviceWorker' in navigator &&
          'PushManager' in window &&
          'Notification' in window,
        appleMobile,
        standalone:
          window.matchMedia?.('(display-mode: standalone)').matches === true ||
          (navigator as Navigator & { standalone?: boolean }).standalone ===
            true,
        embedded: /Instagram|FBAN|FBAV|WhatsApp|; wv\)|Line\//i.test(
          navigator.userAgent,
        ),
      });
      if (
        (capability === 'home_screen' && data?.push) ||
        capability === 'open_browser'
      ) {
        setSheet(appleMobile ? 'apple' : 'embedded');
        next = appleMobile ? 'home_screen' : 'unsupported';
        return;
      }
      if (!data?.push || capability !== 'background') {
        next = (await enableSound()) ? 'foreground' : 'unsupported';
        return;
      }
      if (!data.publicKey) {
        void enableSound();
        return;
      }
      // Call while the click's activation is live. Do not wait for audio or the worker.
      const permission =
        Notification.permission === 'default'
          ? withNotificationTimeout(Notification.requestPermission(), 15000)
          : Promise.resolve(Notification.permission);
      void enableSound();
      if ((await permission) !== 'granted') {
        next = 'denied';
        return;
      }
      const subscription = await subscribeOrderPush(
        siteBase + '/',
        data.publicKey,
      );
      const result = await withNotificationTimeout(
        api<{ status: PreparationStatus }>('buzzer_subscribe', {
          token,
          subscription: subscription.toJSON(),
          language: isArabic ? 'ar' : 'en',
        }),
      );
      if (result.status !== 'preparing') return;
      setBackgroundOrder(token);
      next = 'background';
    } catch {
      next = 'retry';
    } finally {
      setNotice(next);
      notificationRequest.current = false;
    }
  }

  const unavailable =
    (token !== null && !validToken) ||
    (manualNumber !== null && !validNumber) ||
    (routeReady && token === null && manualNumber === null) ||
    (query.error as { code?: string } | null)?.code === 'NOT_FOUND';
  return (
    <TrackingScreen
      orderLink={
        validToken && token && data && !unavailable
          ? location.origin + siteBase + trackingHref(token)
          : undefined
      }
      arabic={isArabic}
      onLanguage={() => setLanguage(isArabic ? 'en' : 'ar')}
      logo={[siteBase, 'assets', 'bareeq-logo.png'].join('/')}
      order={unavailable ? undefined : data}
      unavailable={unavailable}
      connectionError={query.isError}
      reconnect={() => void refetch()}
      notice={notice}
      sound={sound}
      sheet={sheet}
      closeSheet={() => setSheet(null)}
      notify={() => void requestAlert()}
      enableSound={() => void requestAlert(true)}
    />
  );
}
