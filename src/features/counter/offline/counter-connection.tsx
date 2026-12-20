import { useEffect } from 'react';
import { basePath } from '@/router';
import type { BackendConnection } from './connectivity';

export function CounterConnection({
  isArabic,
  status,
}: {
  isArabic: boolean;
  status: BackendConnection;
}) {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      const scope = basePath() + '/';
      void navigator.serviceWorker
        .register(scope + 'sw.js', { scope })
        .catch(() => {
          // Continue using the online register if the shell cannot be installed.
        });
    }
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
