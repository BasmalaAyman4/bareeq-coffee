import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CameraOff, ImageUp, Loader2, Timer, Zap } from 'lucide-react';
import site from '@/data/site.json';
import { useI18n } from '@/i18n/i18n-provider';
import { ScanQrIcon } from '@/layouts/storefront/mobile-navigation';
import {
  extractTrackingToken,
  findCachedTokenByOrderNumber,
  getActiveTracking,
  normalizeOrderNumberInput,
  trackingHref,
  trackingNumberHref,
  updateActiveTracking,
} from '@/lib/active-tracking';
import Link, { basePath, navigate } from '@/router';
import { api } from '@/services/api';

declare const __ASSET_VERSION__: string;

type BarcodeDetectorInstance = {
  detect: (
    source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap,
  ) => Promise<Array<{ rawValue?: string }>>;
};

type BarcodeDetectorConstructor = {
  new (options: { formats: string[] }): BarcodeDetectorInstance;
  getSupportedFormats?: () => Promise<string[]>;
};

type QrDecoderModule = {
  decodeQrImageData: (
    data: Uint8ClampedArray,
    width: number,
    height: number,
    attemptInverted?: boolean,
  ) => string | null;
};

let decoderPromise: Promise<QrDecoderModule> | null = null;
function loadQrDecoder(): Promise<QrDecoderModule> {
  if (!decoderPromise) {
    const prefix = basePath();
    const url = `${prefix}/assets/qr-decoder.js?v=${__ASSET_VERSION__}`;
    decoderPromise = import(/* @vite-ignore */ url) as Promise<QrDecoderModule>;
  }
  return decoderPromise;
}

async function createNativeDetector(): Promise<BarcodeDetectorInstance | null> {
  if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
    return null;
  }
  const Detector = (
    window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }
  ).BarcodeDetector;
  if (!Detector) return null;
  try {
    if (Detector.getSupportedFormats) {
      const formats = await Detector.getSupportedFormats();
      if (!formats.includes('qr_code')) return null;
    }
    return new Detector({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

type CameraStatus = 'starting' | 'active' | 'denied' | 'unavailable';

export function QrScanner() {
  const { isArabic, dir } = useI18n();
  const l = useCallback(
    (en: string, ar: string) => (isArabic ? ar : en),
    [isArabic],
  );

  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const completedRef = useRef(false);
  const invalidTimerRef = useRef<number | null>(null);
  const handleDecodedRef = useRef<(rawValue: string) => boolean>(() => false);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('starting');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [scanFeedback, setScanFeedback] = useState('');
  const [manualValue, setManualValue] = useState('');
  const [manualError, setManualError] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [sessionId, setSessionId] = useState(0);
  const [recentOrders, setRecentOrders] = useState<
    Array<{ token: string; number?: string }>
  >([]);

  useEffect(() => {
    const sync = () => setRecentOrders(getActiveTracking());
    sync();
    window.addEventListener('bareeq:tracking', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('bareeq:tracking', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const stopCamera = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const showScanWarning = useCallback((message: string) => {
    setScanFeedback(message);
    if (invalidTimerRef.current !== null) {
      window.clearTimeout(invalidTimerRef.current);
    }
    invalidTimerRef.current = window.setTimeout(() => {
      setScanFeedback('');
      invalidTimerRef.current = null;
    }, 2200);
  }, []);

  const handleDecodedText = useCallback(
    (rawValue: string) => {
      if (completedRef.current) return false;
      const website = window.location.origin + basePath() + '/';
      const token = extractTrackingToken(rawValue, website, site.sourceUrl);
      if (!token) {
        showScanWarning(
          l(
            'This QR code is not a Bareeq order receipt.',
            'الكود ده مش كود متابعة طلب من بريق.',
          ),
        );
        return false;
      }
      completedRef.current = true;
      stopCamera();
      navigator.vibrate?.(45);
      updateActiveTracking(token, true);
      navigate(trackingHref(token));
      return true;
    },
    [l, showScanWarning, stopCamera],
  );
  handleDecodedRef.current = handleDecodedText;

  useEffect(() => {
    completedRef.current = false;
    let cancelled = false;
    let frameTimer: number | null = null;
    let rafId: number | null = null;
    let frameCount = 0;

    async function start() {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setCameraStatus('unavailable');
        return;
      }
      setCameraStatus('starting');

      const nativeDetectorPromise = createNativeDetector();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 1280 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const [videoTrack] = stream.getVideoTracks();
        const capabilities = videoTrack?.getCapabilities?.() as
          (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        setTorchSupported(Boolean(capabilities?.torch));

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => {});
        if (cancelled) return;
        setCameraStatus('active');

        const nativeDetector = await nativeDetectorPromise;
        const decoder = nativeDetector ? null : await loadQrDecoder();
        if (cancelled) return;

        const scanFrame = async () => {
          if (cancelled || completedRef.current) return;
          const activeVideo = videoRef.current;
          if (
            activeVideo &&
            activeVideo.readyState >= 2 &&
            activeVideo.videoWidth > 0 &&
            activeVideo.videoHeight > 0 &&
            !document.hidden
          ) {
            try {
              let raw: string | null = null;
              if (nativeDetector) {
                const codes = await nativeDetector.detect(activeVideo);
                raw = codes.find((code) => code.rawValue)?.rawValue ?? null;
              } else if (decoder) {
                const vw = activeVideo.videoWidth;
                const vh = activeVideo.videoHeight;
                // Center-crop 78% square and downscale to <=480px for fast decoding.
                const cropSize = Math.round(Math.min(vw, vh) * 0.78);
                const sx = Math.round((vw - cropSize) / 2);
                const sy = Math.round((vh - cropSize) / 2);
                const targetSize = Math.min(480, cropSize);

                if (!canvasRef.current) {
                  canvasRef.current = document.createElement('canvas');
                }
                const canvas = canvasRef.current;
                if (
                  canvas.width !== targetSize ||
                  canvas.height !== targetSize
                ) {
                  canvas.width = targetSize;
                  canvas.height = targetSize;
                }
                const ctx = canvas.getContext('2d', {
                  willReadFrequently: true,
                });
                if (ctx) {
                  ctx.drawImage(
                    activeVideo,
                    sx,
                    sy,
                    cropSize,
                    cropSize,
                    0,
                    0,
                    targetSize,
                    targetSize,
                  );
                  const imageData = ctx.getImageData(
                    0,
                    0,
                    targetSize,
                    targetSize,
                  );
                  frameCount += 1;
                  raw = decoder.decodeQrImageData(
                    imageData.data,
                    targetSize,
                    targetSize,
                    frameCount % 4 === 0,
                  );
                }
              }
              if (raw && handleDecodedRef.current(raw)) return;
            } catch {
              // Keep scanning smoothly across transient frame errors.
            }
          }
          if (!cancelled && !completedRef.current) {
            frameTimer = window.setTimeout(() => {
              rafId = window.requestAnimationFrame(() => {
                void scanFrame();
              });
            }, 110);
          }
        };

        void scanFrame();
      } catch (error) {
        if (cancelled) return;
        const name = (error as { name?: string })?.name;
        setCameraStatus(
          name === 'NotAllowedError' || name === 'PermissionDeniedError'
            ? 'denied'
            : 'unavailable',
        );
      }
    }

    void start();

    const onVisibilityChange = () => {
      if (document.hidden) {
        stopCamera();
      } else if (!completedRef.current && !streamRef.current) {
        setSessionId((value) => value + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      if (frameTimer !== null) window.clearTimeout(frameTimer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (invalidTimerRef.current !== null) {
        window.clearTimeout(invalidTimerRef.current);
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stopCamera();
    };
  }, [sessionId, stopCamera]);

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }

  async function handleImageUpload(file: File | undefined) {
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const nativeDetector = await createNativeDetector();
        let raw: string | null = null;
        if (nativeDetector) {
          const codes = await nativeDetector.detect(bitmap);
          raw = codes.find((code) => code.rawValue)?.rawValue ?? null;
        }
        if (!raw) {
          const maxDim = 960;
          const scale = Math.min(
            1,
            maxDim / Math.max(bitmap.width, bitmap.height),
          );
          const w = Math.max(1, Math.round(bitmap.width * scale));
          const h = Math.max(1, Math.round(bitmap.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(bitmap, 0, 0, w, h);
            const imageData = ctx.getImageData(0, 0, w, h);
            const decoder = await loadQrDecoder();
            raw = decoder.decodeQrImageData(imageData.data, w, h, true);
          }
        }
        if (!raw) {
          showScanWarning(
            l(
              'No QR code found in this photo. Try a clearer photo of the receipt.',
              'لم يتم العثور على كود QR في الصورة. جرّب صورة أوضح للريسيت.',
            ),
          );
          return;
        }
        handleDecodedText(raw);
      } finally {
        bitmap.close();
      }
    } catch {
      showScanWarning(
        l(
          'Could not read this image. Please try another photo.',
          'تعذر قراءة الصورة. جرّب صورة أخرى.',
        ),
      );
    }
  }

  async function handleManualSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (manualBusy) return;
    const trimmed = manualValue.trim();
    if (!trimmed) {
      setManualError(
        l(
          'Enter your receipt order number first.',
          'أدخل رقم الطلب الموجود على الريسيت أولًا.',
        ),
      );
      return;
    }

    const website = window.location.origin + basePath() + '/';
    const directToken = extractTrackingToken(trimmed, website, site.sourceUrl);
    if (directToken) {
      setManualError('');
      updateActiveTracking(directToken, true);
      navigate(trackingHref(directToken));
      return;
    }

    const orderNumber = normalizeOrderNumberInput(trimmed);
    if (!orderNumber) {
      setManualError(
        l(
          'Enter a valid order number (for example: 025).',
          'أدخل رقم طلب صحيح (مثال: 025).',
        ),
      );
      return;
    }

    const cachedToken = findCachedTokenByOrderNumber(orderNumber);
    if (cachedToken) {
      setManualError('');
      navigate(trackingHref(cachedToken));
      return;
    }

    setManualBusy(true);
    setManualError('');
    try {
      await api('buzzer_track_number', { number: orderNumber });
      navigate(trackingNumberHref(orderNumber));
    } catch (error) {
      const code = (error as { code?: string })?.code;
      setManualError(
        code === 'NOT_FOUND'
          ? l(
              `No active order #${orderNumber} found right now. Try scanning the QR code on your receipt.`,
              `لم يتم العثور على طلب نشط برقم #${orderNumber} حاليًا. امسح الكود الموجود على الريسيت.`,
            )
          : l(
              'Unable to look up by number right now. Please scan the QR code on your receipt.',
              'تعذر البحث برقم الطلب حاليًا. امسح الكود الموجود على الريسيت.',
            ),
      );
    } finally {
      setManualBusy(false);
    }
  }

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
          className={
            'h-full w-full object-cover transition-opacity duration-300 ' +
            (cameraStatus === 'active' ? 'opacity-100' : 'opacity-0')
          }
        />

        {/* Edge vignette over live video */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_38%,rgba(16,9,7,0.58)_100%)]"
        />

        {/* Top torch button (matches design) */}
        <div className="absolute inset-x-4 top-4 z-20 flex items-center justify-between">
          <button
            type="button"
            onClick={() => void toggleTorch()}
            disabled={!torchSupported}
            aria-pressed={torchOn}
            aria-label={l('Toggle flash', 'تشغيل الفلاش')}
            className={
              'grid size-10 place-items-center rounded-full border border-solid backdrop-blur-sm transition ' +
              (torchOn
                ? 'border-[#f4cf8d] bg-[#f4cf8d]/25 text-[#ffe8ba]'
                : 'border-white/35 bg-black/35 text-white') +
              (!torchSupported ? ' opacity-55' : ' hover:bg-black/50')
            }
          >
            <Zap size={18} strokeWidth={1.9} aria-hidden="true" />
          </button>
          {cameraStatus === 'active' && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label={l('Upload receipt QR photo', 'رفع صورة كود الريسيت')}
              className="grid size-10 place-items-center rounded-full border border-solid border-white/30 bg-black/35 text-white backdrop-blur-sm transition hover:bg-black/50"
            >
              <ImageUp size={17} strokeWidth={1.85} aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Viewfinder corner brackets & laser scan beam */}
        {cameraStatus === 'active' && (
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

        {/* Starting / Denied / Unavailable overlays */}
        {cameraStatus !== 'active' && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#241612]/90 px-6 text-center text-[#fff9f1]">
            {cameraStatus === 'starting' ? (
              <>
                <Loader2
                  size={28}
                  className="animate-spin text-[#e9b967]"
                  aria-hidden="true"
                />
                <p className="m-0 text-sm text-[#f5ebdd]">
                  {l('Starting camera…', 'جاري تشغيل الكاميرا…')}
                </p>
              </>
            ) : (
              <>
                <span className="grid size-12 place-items-center rounded-full bg-white/10 text-[#f5ebdd]">
                  <CameraOff size={22} aria-hidden="true" />
                </span>
                <p className="m-0 max-w-[26ch] text-sm font-medium leading-relaxed text-[#fff9f1]">
                  {cameraStatus === 'denied'
                    ? l(
                        'Camera permission is needed to scan your receipt QR code.',
                        'نحتاج إذن الكاميرا لمسح كود الريسيت.',
                      )
                    : l(
                        'Camera is unavailable on this device or browser.',
                        'الكاميرا غير متاحة على هذا الجهاز أو المتصفح.',
                      )}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSessionId((v) => v + 1)}
                    className="min-h-10 rounded-full border-0 bg-bareeq-burgundy px-4 text-xs font-semibold text-[#fff9f1] transition hover:bg-[#5b1820]"
                  >
                    {l('Enable camera', 'تشغيل الكاميرا')}
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-solid border-white/30 bg-white/10 px-4 text-xs font-semibold text-[#fff9f1] transition hover:bg-white/20"
                  >
                    <ImageUp size={15} aria-hidden="true" />
                    {l('Upload QR photo', 'اختر صورة الكود')}
                  </button>
                </div>
              </>
            )}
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

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            void handleImageUpload(file);
          }}
        />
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

      {/* Manual Order Entry */}
      <div className="mt-6">
        <div className="flex items-center gap-3">
          <span className="h-px flex-1 bg-[#e5d5cc]" aria-hidden="true" />
          <span className="text-xs font-semibold text-bareeq-burgundy">
            {l('Or enter order number manually', 'أو ادخل رقم الطلب يدويًا')}
          </span>
          <span className="h-px flex-1 bg-[#e5d5cc]" aria-hidden="true" />
        </div>

        <form
          className="mt-3.5 flex items-stretch gap-2.5"
          onSubmit={(event) => void handleManualSubmit(event)}
          noValidate
        >
          <label className="flex min-h-12 flex-1 min-w-0 items-center gap-2 rounded-2xl border border-solid border-[#dfd0c7] bg-white px-3.5 transition focus-within:border-[#741f28] focus-within:ring-2 focus-within:ring-[#741f28]/10">
            <span
              className="select-none text-base font-bold text-[#4b1519]"
              aria-hidden="true"
            >
              #
            </span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              maxLength={512}
              value={manualValue}
              onChange={(event) => {
                setManualValue(event.target.value);
                if (manualError) setManualError('');
              }}
              placeholder={l('e.g. 025', 'مثال: 025')}
              aria-label={l('Order number', 'رقم الطلب')}
              aria-invalid={Boolean(manualError)}
              className="w-full min-w-0 border-0 bg-transparent text-sm text-[#4b1519] placeholder:text-[#a18c84] focus:outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={manualBusy}
            className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-2xl border-0 bg-bareeq-burgundy px-5 text-sm font-semibold text-[#fff9f1] transition hover:bg-[#5b1820] disabled:opacity-60"
          >
            {manualBusy && (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            )}
            {l('Track order', 'تتبع الطلب')}
          </button>
        </form>

        {manualError && (
          <p
            role="alert"
            className="mt-2 text-center text-xs font-medium text-[#9f232b]"
          >
            {manualError}
          </p>
        )}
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
    </section>
  );
}
