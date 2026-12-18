import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@/components/ui/modal';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/i18n/i18n-provider';
import {
  receiptHtml,
  renderCounterReceipt,
  type ReceiptOrder,
  type ReceiptTracking,
} from '../receipt';
import { api } from '@/services/api';

import {
  offlineReceiptOrder,
  type OfflineReceiptSnapshot,
} from '../offline/offline-receipt';

const RECEIPT_WIDTH_MM = 80;

export function CounterReceipt({
  orderId,
  checkoutTracking,
  offlineSnapshot,
  onClose,
}: {
  orderId: string | null;
  checkoutTracking?: ReceiptTracking;
  offlineSnapshot?: OfflineReceiptSnapshot;
  onClose: () => void;
}) {
  const { isArabic } = useI18n();
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [trackingUnavailable, setTrackingUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);
  const [ready, setReady] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (!orderId && !offlineSnapshot) return;
    let cancelled = false;
    setHtml('');
    setError('');
    setTrackingUnavailable(false);
    setReady(false);
    if (offlineSnapshot) {
      const logo = new URL(
        (location.pathname.startsWith('/bareeq-coffee')
          ? '/bareeq-coffee'
          : '') + '/assets/bareeq-logo.png',
        location.origin,
      ).href;
      setHtml(
        receiptHtml(
          offlineReceiptOrder(offlineSnapshot),
          RECEIPT_WIDTH_MM,
          logo,
          '',
          offlineSnapshot.employeeName,
        ),
      );
      return;
    }
    if (!orderId) return;
    void (async () => {
      try {
        const [result, tracking] = await Promise.all([
          supabase
            .from('orders')
            .select(
              '*,order_items(*,order_item_modifiers(*)),payments(*),branches(name)',
            )
            .eq('id', orderId)
            .single(),
          retry === 0 && checkoutTracking?.state === 'ready'
            ? checkoutTracking
            : api<ReceiptTracking>('buzzer_receipt', {
                order_id: orderId,
              }).catch((): ReceiptTracking => ({ state: 'unavailable' })),
        ]);
        if (result.error) throw result.error;
        // Fixed receipt operator requested by the cafe owner.
        const logo = new URL(
          `${location.pathname.startsWith('/bareeq-coffee') ? '/bareeq-coffee' : ''}/assets/bareeq-logo.png`,
          location.origin,
        ).href;
        const markup = await renderCounterReceipt(
          result.data as ReceiptOrder,
          logo,
          isArabic,
          tracking,
          async (url, options) =>
            (await import('qrcode/lib/browser.js')).toDataURL(url, options),
        );
        if (!cancelled) {
          setHtml(markup);
          setTrackingUnavailable(
            tracking?.state !== 'not_applicable' &&
              !markup.includes('class="qr"'),
          );
        }
      } catch (failure) {
        if (!cancelled)
          setError(
            failure instanceof Error &&
              failure.message === 'TRACKING_RECEIPT_UNAVAILABLE'
              ? isArabic
                ? 'تم حفظ الطلب، لكن رابط المتابعة غير متاح. أعد محاولة تحميل الإيصال دون تحصيل الدفع مرة أخرى.'
                : 'Order saved, but its tracking link is unavailable. Retry the receipt without collecting payment again.'
              : isArabic
                ? 'الطلب محفوظ. تعذّر تحميل الريسيت؛ أعيدي المحاولة بدون إنشاء طلب جديد.'
                : 'Order saved. Receipt could not load. Retry without creating another order.',
          );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [orderId, retry, isArabic, checkoutTracking, offlineSnapshot]);
  const print = () => {
    frame.current?.contentWindow?.focus();
    frame.current?.contentWindow?.print();
  };
  return (
    <Dialog
      open={!!orderId || !!offlineSnapshot}
      title={isArabic ? 'ريسيت الطلب' : 'Order receipt'}
      onClose={onClose}
    >
      <div
        style={{
          display: 'flex',
          gap: 12,
          alignItems: 'center',
          flexWrap: 'wrap',
          marginBottom: 16,
        }}
      >
        <button className="button" disabled={!ready} onClick={print}>
          {isArabic ? 'طباعة الريسيت' : 'Print receipt'}
        </button>
      </div>
      <p>
        {isArabic
          ? 'اختاري الطابعة الحرارية، مقياس 100%، وأوقفي رؤوس وتذييلات المتصفح.'
          : 'Select the thermal printer, 100% scale, and disable browser headers and footers.'}
      </p>
      {trackingUnavailable && (
        <p role="status">
          {isArabic
            ? 'رابط التتبع غير متاح. يمكنك طباعة إيصال البيع الآن.'
            : 'Tracking is unavailable. You can print the sales receipt now.'}{' '}
          <button type="button" onClick={() => setRetry((x) => x + 1)}>
            {isArabic ? 'إعادة المحاولة' : 'Retry tracking'}
          </button>
        </p>
      )}
      {error ? (
        <p role="alert">
          {error}{' '}
          <button onClick={() => setRetry((x) => x + 1)}>
            {isArabic ? 'إعادة المحاولة' : 'Retry'}
          </button>
        </p>
      ) : !html ? (
        <p role="status">{isArabic ? 'تحميل الريسيت…' : 'Loading receipt…'}</p>
      ) : (
        <iframe
          ref={frame}
          title={isArabic ? 'معاينة الريسيت' : 'Receipt preview'}
          srcDoc={html}
          style={{
            display: 'block',
            width: `${RECEIPT_WIDTH_MM}mm`,
            maxWidth: '100%',
            height: 570,
            border: 0,
            margin: 'auto',
            background: 'white',
          }}
          onLoad={async () => {
            const doc = frame.current?.contentDocument;
            if (!doc) return;
            await doc.fonts.ready;
            await Promise.all(
              Array.from(doc.images).map((img) => img.decode().catch(() => {})),
            );
            if (frame.current?.contentDocument === doc) setReady(true);
          }}
        />
      )}
    </Dialog>
  );
}
