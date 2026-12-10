export async function withNotificationTimeout<T>(
  operation: Promise<T>,
  milliseconds = 8000,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('NOTIFICATION_TIMEOUT')),
          milliseconds,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function subscribeOrderPush(scope: string, publicKey: string) {
  const registration = await withNotificationTimeout(
    navigator.serviceWorker.register(scope + 'sw.js', {
      scope,
      updateViaCache: 'none',
    }),
  );
  const active = registration.active
    ? registration
    : await withNotificationTimeout(navigator.serviceWorker.ready);
  if (new URL(active.scope).pathname !== scope)
    throw new Error('PUSH_SCOPE_MISMATCH');
  const base64 = publicKey.replace(/-/g, '+').replace(/_/g, '/');
  const key = Uint8Array.from(
    atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')),
    (char) => char.charCodeAt(0),
  );
  const subscription = await withNotificationTimeout(
    active.pushManager.getSubscription(),
  );
  return (
    subscription ??
    (await withNotificationTimeout(
      active.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      }),
    ))
  );
}
