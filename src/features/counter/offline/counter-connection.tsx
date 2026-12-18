import { useEffect, useState } from 'react';
import { config } from '@/lib/supabase';
import { basePath } from '@/router';
import { watchCounterConnection, type BackendConnection } from './connectivity';

export function CounterConnection({ isArabic }: { isArabic: boolean }) {
  const [status, setStatus] = useState<BackendConnection>('checking');
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      const scope = basePath() + '/';
      void navigator.serviceWorker
        .register(scope + 'sw.js', { scope })
        .catch(() => {
          // Continue using the online register if the shell cannot be installed.
        });
    }
    return watchCounterConnection({
      onStatus: setStatus,
      probe: async (signal) => {
        const response = await fetch(
          config.url + '/rest/v1/products?select=id&limit=1',
          {
            headers: { apikey: config.key },
            cache: 'no-store',
            signal,
          },
        );
        return response.ok;
      },
    });
  }, []);

  const label = {
    online: isArabic ? 'متصل' : 'Online',
    offline: isArabic ? 'بدون إنترنت' : 'Offline',
    unavailable: isArabic
      ? 'الخادم غير متاح مؤقتًا'
      : 'Backend temporarily unavailable',
    checking: isArabic ? 'جاري التحقق من الاتصال' : 'Checking connection',
  }[status];

  return (
    <span
      role="status"
      className={
        status === 'online'
          ? 'text-xs text-green-800'
          : 'text-xs text-amber-800'
      }
    >
      {label}
    </span>
  );
}
