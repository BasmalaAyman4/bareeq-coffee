import { useEffect, useRef, useState } from 'react';
import { Dialog } from '@/components/ui/modal';
import { supabase } from '@/lib/supabase';
import { useI18n } from '@/i18n/i18n-provider';
import { receiptHtml, RECEIPT_SITE, type ReceiptOrder } from '../receipt';

const RECEIPT_WIDTH_MM = 80;

export function CounterReceipt({
  orderId,
  onClose,
}: {
  orderId: string | null;
  onClose: () => void;
}) {
  const { isArabic } = useI18n();
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [ready, setReady] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    setHtml('');
    setError('');
    setReady(false);
    void (async () => {
      try {
        const result = await supabase
          .from('orders')
          .select('*,order_items(*,order_item_modifiers(*)),payments(*)')
          .eq('id', orderId)
          .single();
        if (result.error) throw result.error;
        const { toDataURL } = await import('qrcode/lib/browser.js');
        const qr = await toDataURL(RECEIPT_SITE, {
          width: 320,
          margin: 4,
          errorCorrectionLevel: 'M',
        });
        // The staff login is shared: do not invent a named operator from the sample.
        const logo = new URL(
          `${location.pathname.startsWith('/bareeq-coffee') ? '/bareeq-coffee' : ''}/assets/bareeq-logo.png`,
          location.origin,
        ).href;
        if (!cancelled)
          setHtml(
            receiptHtml(
              result.data as ReceiptOrder,
              RECEIPT_WIDTH_MM,
              logo,
              qr,
              'Cashier',
            ),
          );
      } catch {
        if (!cancelled)
          setError(
            isArabic
              ? 'الطلب محفوظ. تعذّر تحميل الريسيت؛ أعيدي المحاولة بدون إنشاء طلب جديد.'
              : 'Order saved. Receipt could not load. Retry without creating another order.',
          );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [orderId, retry, isArabic]);
  const print = () => {
    frame.current?.contentWindow?.focus();
    frame.current?.contentWindow?.print();
  };
  return (
    <Dialog
      open={!!orderId}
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
