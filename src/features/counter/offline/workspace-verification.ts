export type SignedCounterWorkspace = { payload: string; signature: string };

export type CounterWorkspaceScope = {
  leaseId: string;
  organizationId: string;
  branchId: string;
  employeeId: string;
  installationId: string;
};

export type VerifiedCounterWorkspace = CounterWorkspaceScope & {
  version: 1;
  snapshotOnly?: boolean;
  issuedAt: number;
  expiresAt: number;
  remaining: Record<string, string>;
  ingredients?: Record<
    string,
    { name: string; name_ar?: string; unit: string }
  >;
  options: {
    id: string;
    item: unknown;
    paymentMethod: 'cash' | 'card';
    priceMinor: number;
    recipe: unknown;
  }[];
};

/** Supply the trusted deployment key, never a key read from local workspace data. */
export async function verifyCounterWorkspace(
  signed: SignedCounterWorkspace,
  publicKey: JsonWebKey,
  scope: CounterWorkspaceScope,
  now = Date.now(),
): Promise<VerifiedCounterWorkspace> {
  if (
    signed.payload.length > 2_000_000 ||
    !/^[A-Za-z0-9+/]{86}==$/.test(signed.signature)
  )
    throw new Error('OFFLINE_WORKSPACE_INVALID');
  const key = await crypto.subtle.importKey(
    'jwk',
    publicKey,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
  const signature = Uint8Array.from(atob(signed.signature), (character) =>
    character.charCodeAt(0),
  );
  if (
    !(await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      signature,
      new TextEncoder().encode(signed.payload),
    ))
  )
    throw new Error('OFFLINE_WORKSPACE_SIGNATURE_INVALID');

  const data: VerifiedCounterWorkspace = JSON.parse(signed.payload);
  if (data.version !== 1 || !Array.isArray(data.options))
    throw new Error('OFFLINE_WORKSPACE_INVALID');
  const keys = [
    'leaseId',
    'organizationId',
    'branchId',
    'employeeId',
    'installationId',
  ] as const;
  if (keys.some((field) => !scope[field] || data[field] !== scope[field]))
    throw new Error('OFFLINE_WORKSPACE_SCOPE_MISMATCH');
  if (
    !Number.isSafeInteger(data.issuedAt) ||
    !Number.isSafeInteger(data.expiresAt) ||
    data.issuedAt > now ||
    data.expiresAt <= now ||
    data.expiresAt - data.issuedAt > 8 * 60 * 60 * 1000
  )
    throw new Error('OFFLINE_LEASE_EXPIRED');
  return data;
}
