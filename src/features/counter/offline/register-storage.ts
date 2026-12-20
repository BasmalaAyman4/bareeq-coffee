import { config } from '@/lib/supabase';
import { openCounterDatabase } from './catalog-storage';
import {
  verifyCounterWorkspace,
  type CounterWorkspaceScope,
  type SignedCounterWorkspace,
  type VerifiedCounterWorkspace,
} from './workspace-verification';
import type {
  OfflinePartition,
  OfflineSale,
  OfflineWorkspace,
} from './sale-journal';
import type { CounterLine } from '../model';

export function localOfflineKey(): JsonWebKey | undefined {
  if (typeof location === 'undefined' || !config.offlinePublicKey) return;
  const api = new URL(config.url);
  const loopback = ['localhost', '127.0.0.1', '[::1]'];
  const local =
    loopback.includes(location.hostname) && loopback.includes(api.hostname);
  const hosted =
    location.protocol === 'https:' &&
    api.protocol === 'https:' &&
    location.origin === config.offlineHostedOrigin &&
    api.origin === config.offlineHostedApiOrigin;
  if (local || hosted) return JSON.parse(config.offlinePublicKey);
}

export type DeviceEnrollment = CounterWorkspaceScope & {
  deviceSecret: string;
  branchName: string;
  employeeName: string;
  currency: string;
};
type Stored = { enrollment: DeviceEnrollment; signed: SignedCounterWorkspace };
type Catalog = {
  products: CounterLine['product'][];
  categories: { id: string; name: string; name_ar?: string | null }[];
};
export type OfflineRegister = Stored & {
  manifest: VerifiedCounterWorkspace;
  partition: OfflinePartition;
  workspace: OfflineWorkspace;
  catalog: Catalog;
};
export type QueueEntry = {
  partition: OfflinePartition;
  transactionId: string;
  state: 'pending' | 'synchronized' | 'requires_attention';
  createdAt: number;
  retryAt?: number;
  attempts?: number;
  orderId?: string;
  issue?: string;
};

export async function counterStore<T>(
  stores: string[],
  mode: IDBTransactionMode,
  action: (tx: IDBTransaction, setResult: (value: T) => void) => void,
): Promise<T> {
  const db = await openCounterDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(
        stores,
        mode,
        mode === 'readwrite' ? { durability: 'strict' } : undefined,
      );
      let result: T;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () =>
        reject(tx.error ?? new Error('OFFLINE_STORAGE_FAILED'));
      try {
        action(tx, (value) => {
          result = value;
        });
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

const partitionFor = (e: DeviceEnrollment): OfflinePartition => [
  e.organizationId,
  e.branchId,
  e.employeeId,
  e.installationId,
];
const enrollmentKey = (employeeId: string) =>
  'offline-enrollment:' + employeeId;

export async function readEnrollment(employeeId: string) {
  return counterStore<Stored | undefined>(
    ['metadata'],
    'readonly',
    (tx, finish) => {
      const query = tx.objectStore('metadata').get(enrollmentKey(employeeId));
      query.onsuccess = () => finish(query.result);
    },
  );
}

export async function initializeRegister(
  enrollment: DeviceEnrollment,
  signed: SignedCounterWorkspace,
  trustedKey: JsonWebKey,
) {
  const manifest = await verifyCounterWorkspace(signed, trustedKey, enrollment);
  if (!manifest.snapshotOnly)
    throw new Error('OFFLINE_SNAPSHOT_UPGRADE_REQUIRED');
  const partition = partitionFor(enrollment);
  const options: OfflineWorkspace['options'] = {};
  for (const option of manifest.options) {
    if (
      (option.paymentMethod !== 'cash' && option.paymentMethod !== 'card') ||
      !Number.isSafeInteger(option.priceMinor) ||
      option.priceMinor < 0
    )
      continue;
    const recipe = option.recipe as {
      recipe_ids: string[];
      ingredients: { item_id: string; quantity: number }[];
    };
    const requirements = Object.fromEntries(
      recipe.ingredients.map((item) => [
        item.item_id,
        String(Math.round(item.quantity * 1000000)),
      ]),
    );
    options[option.id] = {
      name: (option.item as { product_id: string }).product_id,
      priceMinor: option.priceMinor,
      recipeVersion: recipe.recipe_ids.join(','),
      requirements,
    };
  }
  await counterStore<void>(
    ['metadata', 'offline-workspaces', 'catalog', 'offline-queue'],
    'readwrite',
    (tx) => {
      const catalog = tx.objectStore('catalog').get(partition);
      catalog.onsuccess = () => {
        if (!catalog.result) {
          tx.abort();
          return;
        }
        for (const option of manifest.options) {
          if (!options[option.id]) continue;
          const item = option.item as { product_id: string };
          options[option.id].name =
            (catalog.result as Catalog).products.find(
              (p) => p.id === item.product_id,
            )?.name ?? item.product_id;
        }
        const workspace = tx.objectStore('offline-workspaces');
        const previous = workspace.get(partition);
        previous.onsuccess = () => {
          // Keep the old enrollment until its pending sales have replayed.
          const queue = tx
            .objectStore('offline-queue')
            .index('partition')
            .getAll(partition);
          queue.onsuccess = () => {
            if (previous.result?.leaseId === enrollment.leaseId) return;
            if (
              (queue.result as QueueEntry[]).some(
                (row) => row.state === 'pending',
              )
            )
              return;
            workspace.put(
              {
                leaseId: enrollment.leaseId,
                expiresAt: manifest.expiresAt,
                options,
                remaining: manifest.remaining,
                ingredients: manifest.ingredients,
                cart: [],
                cartRevision: crypto.randomUUID(),
                paymentMethods: manifest.options
                  .filter((option) => Object.hasOwn(options, option.id))
                  .map((option) => option.paymentMethod)
                  .filter(
                    (method, index, methods) =>
                      methods.indexOf(method) === index,
                  ),
              } satisfies OfflineWorkspace,
              partition,
            );
            tx.objectStore('metadata').put(
              { enrollment, signed },
              enrollmentKey(enrollment.employeeId),
            );
          };
        };
      };
    },
  );
}

export async function restoreRegister(
  employeeId: string,
  trustedKey: JsonWebKey,
): Promise<OfflineRegister | undefined> {
  const stored = await readEnrollment(employeeId);
  if (!stored || stored.enrollment.employeeId !== employeeId) return;
  const manifest = await verifyCounterWorkspace(
    stored.signed,
    trustedKey,
    stored.enrollment,
  );
  if (!manifest.snapshotOnly) return;
  const partition = partitionFor(stored.enrollment);
  return counterStore(
    ['offline-workspaces', 'catalog'],
    'readonly',
    (tx, finish) => {
      const workspace = tx.objectStore('offline-workspaces').get(partition);
      const catalog = tx.objectStore('catalog').get(partition);
      const loaded = () => {
        if (
          workspace.readyState === 'done' &&
          catalog.readyState === 'done' &&
          workspace.result?.leaseId === manifest.leaseId &&
          catalog.result
        )
          finish({
            ...stored,
            manifest,
            partition,
            workspace: workspace.result,
            catalog: catalog.result,
          });
      };
      workspace.onsuccess = loaded;
      catalog.onsuccess = loaded;
    },
  );
}

export function readOfflineSales(partition: OfflinePartition) {
  return counterStore<{ entry: QueueEntry; sale: OfflineSale }[]>(
    ['offline-queue', 'offline-sales'],
    'readonly',
    (tx, finish) => {
      const entries = tx
        .objectStore('offline-queue')
        .index('partition')
        .getAll(partition);
      const rows: { entry: QueueEntry; sale: OfflineSale }[] = [];
      entries.onsuccess = () => {
        finish(rows);
        for (const entry of entries.result as QueueEntry[]) {
          const request = tx
            .objectStore('offline-sales')
            .get([...partition, entry.transactionId]);
          request.onsuccess = () => {
            if (request.result?.sale)
              rows.push({ entry, sale: request.result.sale });
          };
        }
      };
    },
  );
}

export async function refreshSettledSnapshot(
  enrollment: DeviceEnrollment,
  signed: SignedCounterWorkspace,
  key: JsonWebKey,
) {
  const manifest = await verifyCounterWorkspace(signed, key, enrollment);
  if (!manifest.snapshotOnly || !navigator.onLine) return;
  const partition = partitionFor(enrollment);
  await counterStore<void>(
    ['offline-queue', 'offline-workspaces', 'metadata'],
    'readwrite',
    (tx) => {
      const queue = tx
        .objectStore('offline-queue')
        .index('partition')
        .getAll(partition);
      const storage = tx.objectStore('offline-workspaces');
      queue.onsuccess = () => {
        if (
          !navigator.onLine ||
          (queue.result as QueueEntry[]).some(
            (row) =>
              row.state === 'pending' ||
              (row.state === 'requires_attention' &&
                row.issue === 'INSUFFICIENT_STOCK'),
          )
        )
          return;
        const workspace = storage.get(partition);
        workspace.onsuccess = () => {
          if (
            !navigator.onLine ||
            workspace.result?.leaseId !== manifest.leaseId
          )
            return;
          storage.put(
            {
              ...workspace.result,
              remaining: manifest.remaining,
              ingredients: manifest.ingredients,
            },
            partition,
          );
          tx.objectStore('metadata').put(
            { enrollment, signed },
            enrollmentKey(enrollment.employeeId),
          );
        };
      };
    },
  );
}
