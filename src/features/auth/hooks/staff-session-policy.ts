// Supabase can emit SIGNED_IN repeatedly when a tab regains focus, and
// TOKEN_REFRESHED when credentials rotate. Neither changes the account.
// Keep the workspace and cached queries mounted unless the account changes.
export function createStaffAccountListener(
  onAccountChanged: (userId: string | null) => void,
) {
  let previous: string | null | undefined;
  return (userId: string | null) => {
    if (previous === userId) return;
    previous = userId;
    onAccountChanged(userId);
  };
}

const privateQueryRoots = new Set([
  'staff',
  'orders',
  'organization',
  'inventory',
  'inventory-access',
  'counter-inventory',
  'report',
]);

export function isStaffPrivateQuery(key: readonly unknown[]) {
  return typeof key[0] === 'string' && privateQueryRoots.has(key[0]);
}

export function isStaffAccessDenied(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const { status, code, message } = error as {
    status?: number;
    code?: string;
    message?: string;
  };
  return (
    status === 401 ||
    status === 403 ||
    code === '42501' ||
    (typeof message === 'string' &&
      ['UNAUTHENTICATED', 'FORBIDDEN', 'PASSWORD_CHANGE_REQUIRED'].includes(
        message,
      ))
  );
}
