export type BackendConnection =
  'online' | 'offline' | 'unavailable' | 'checking';

export function watchCounterConnection({
  probe,
  onStatus,
}: {
  probe: (signal: AbortSignal) => Promise<boolean>;
  onStatus: (status: BackendConnection) => void;
}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;
  let closed = false;
  let failures = 0;

  const check = async () => {
    clearTimeout(timer);
    request?.abort();
    if (!navigator.onLine) {
      onStatus('offline');
      return;
    }
    if (document.hidden) return;
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 5000);
    let healthy = false;
    try {
      healthy = await probe(controller.signal);
    } catch {
      // Network loss and backend failures are both retried.
    } finally {
      clearTimeout(timeout);
    }
    if (closed || request !== controller || !navigator.onLine) return;
    failures = healthy ? 0 : failures + 1;
    onStatus(healthy ? 'online' : 'unavailable');
    timer = setTimeout(
      check,
      healthy ? 60000 : Math.min(60000, 3000 * 2 ** Math.min(failures, 5)),
    );
  };
  window.addEventListener('online', check);
  window.addEventListener('offline', check);
  document.addEventListener('visibilitychange', check);
  void check();
  return () => {
    closed = true;
    clearTimeout(timer);
    request?.abort();
    window.removeEventListener('online', check);
    window.removeEventListener('offline', check);
    document.removeEventListener('visibilitychange', check);
  };
}
