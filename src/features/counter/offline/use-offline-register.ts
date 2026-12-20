import { useEffect, useRef, useState } from 'react';
import { api } from '@/services/api';
import { config } from '@/lib/supabase';
import { unitPrice, type CounterLine } from '../model';
import { watchCounterConnection, type BackendConnection } from './connectivity';
import { commitOfflineSale, projectOfflineSale } from './sale-journal';
import {
  counterStore,
  initializeRegister,
  localOfflineKey,
  readEnrollment,
  readOfflineSales,
  restoreRegister,
  refreshSettledSnapshot,
  type DeviceEnrollment,
  type OfflineRegister,
  type QueueEntry,
} from './register-storage';
import {
  verifyCounterWorkspace,
  type SignedCounterWorkspace,
} from './workspace-verification';
import type { OfflineReceiptSnapshot } from './offline-receipt';

const gatewayArgs = (device: DeviceEnrollment) => ({
  lease_id: device.leaseId,
  installation_id: device.installationId,
  device_secret: device.deviceSecret,
});

const sameOptions = (a: string[], b: string[]) =>
  [...a].sort().join(',') === [...b].sort().join(',');
type Tender = OfflineRegister['workspace']['paymentMethods'][number];

export function optionFor(
  register: OfflineRegister,
  line: CounterLine,
  method: Tender,
) {
  return register.manifest.options.find((option) => {
    const item = option.item as {
      product_id: string;
      variant_id?: string;
      modifier_ids?: string[];
    };
    return (
      option.paymentMethod === method &&
      item.product_id === line.product.id &&
      (item.variant_id ?? null) === line.variantId &&
      sameOptions(item.modifier_ids ?? [], line.modifierIds) &&
      option.priceMinor === unitPrice(line)
    );
  });
}

export function restoreCart(register: OfflineRegister): CounterLine[] {
  return register.workspace.cart.flatMap(({ optionId, quantity }) => {
    const item = register.manifest.options.find(
      (option) => option.id === optionId,
    )?.item as
      | { product_id: string; variant_id?: string; modifier_ids?: string[] }
      | undefined;
    const product = register.catalog.products.find(
      (entry) => entry.id === item?.product_id,
    );
    if (!item || !product) return [];
    const variantId = item.variant_id ?? null,
      modifierIds = item.modifier_ids ?? [];
    return [
      {
        key: [product.id, variantId ?? '', ...modifierIds.slice().sort()].join(
          ':',
        ),
        product,
        variantId,
        modifierIds,
        quantity,
      },
    ];
  });
}

function cartOptions(
  register: OfflineRegister,
  lines: CounterLine[],
  method: Tender,
) {
  return lines.map((line) => {
    const option = optionFor(register, line, method);
    if (!option) throw new Error('OFFLINE_OPTION_UNAVAILABLE');
    return { optionId: option.id, quantity: line.quantity };
  });
}

export function checkOfflineCart(
  register: OfflineRegister,
  lines: CounterLine[],
  method: Tender,
) {
  const workspace = {
    ...register.workspace,
    cart: cartOptions(register, lines, method),
  };
  return projectOfflineSale(
    workspace,
    {
      partition: register.partition,
      leaseId: workspace.leaseId,
      cartRevision: workspace.cartRevision,
      transactionId: 'preview',
      payment: { method, collected: true },
    },
    Date.now(),
  );
}

async function writeOfflineCart(
  register: OfflineRegister,
  lines: CounterLine[],
  method: Tender,
) {
  const cart = cartOptions(register, lines, method);
  let validationError: unknown;
  return counterStore<string>(
    ['offline-workspaces'],
    'readwrite',
    (tx, finish) => {
      const store = tx.objectStore('offline-workspaces');
      const request = store.get(register.partition);
      request.onsuccess = () => {
        const state = request.result as
          OfflineRegister['workspace'] | undefined;
        if (
          !state ||
          state.leaseId !== register.manifest.leaseId ||
          Date.now() >= register.manifest.expiresAt
        ) {
          tx.abort();
          return;
        }
        const cartRevision = crypto.randomUUID();
        try {
          if (cart.length)
            projectOfflineSale(
              { ...state, cart, cartRevision },
              {
                partition: register.partition,
                leaseId: state.leaseId,
                cartRevision,
                transactionId: 'preview',
                payment: { method, collected: true },
              },
              Date.now(),
            );
        } catch (error) {
          validationError = error;
          tx.abort();
          return;
        }
        store.put({ ...state, cart, cartRevision }, register.partition);
        finish(cartRevision);
      };
    },
  ).catch((error) => {
    throw validationError ?? error;
  });
}

async function synchronize(employeeId: string, refreshInventory: boolean) {
  const stored = await readEnrollment(employeeId);
  if (
    !stored ||
    stored.enrollment.employeeId !== employeeId ||
    !navigator.locks
  )
    return;
  const device = stored.enrollment;
  const partition: [string, string, string, string] = [
    device.organizationId,
    device.branchId,
    device.employeeId,
    device.installationId,
  ];
  await navigator.locks.request(
    'bareeq-offline:' + partition.join(':'),
    { ifAvailable: true },
    async (lock) => {
      if (!lock) return;
      const rows = await readOfflineSales(partition);
      let synchronized = false;
      for (const { entry, sale } of rows.sort(
        (a, b) => a.entry.createdAt - b.entry.createdAt,
      )) {
        const awaitingStockReview =
          entry.state === 'requires_attention' &&
          entry.issue === 'INSUFFICIENT_STOCK';
        if (
          (!awaitingStockReview && entry.state !== 'pending') ||
          (entry.retryAt ?? 0) > Date.now()
        )
          continue;
        let next: QueueEntry;
        try {
          const result = await api<{
            status: string;
            order_id?: string;
            issue?: string;
          }>('offline_sync', {
            ...gatewayArgs(device),
            lease_id: sale.leaseId,
            transaction_id: sale.transactionId,
            selections: sale.lines.map((line) => ({
              option_id: line.optionId,
              quantity: line.quantity,
            })),
            collected_minor: sale.totalMinor,
            occurred_at: new Date(sale.createdAt).toISOString(),
          });
          if (result.status === 'synchronized' && result.order_id)
            next = {
              ...entry,
              state: 'synchronized',
              orderId: result.order_id,
            };
          else if (result.status === 'requires_attention')
            next = {
              ...entry,
              state: 'requires_attention',
              issue: result.issue,
              retryAt: Date.now() + 60000,
            };
          else throw new Error('OFFLINE_ACKNOWLEDGEMENT_INVALID');
        } catch (error) {
          const failure = error as { code?: string; status?: number };
          if (failure.code === 'OFFLINE_IDEMPOTENCY_CONFLICT')
            next = {
              ...entry,
              state: 'requires_attention',
              issue: failure.code,
            };
          else {
            const attempts = (entry.attempts ?? 0) + 1;
            next = {
              ...entry,
              attempts,
              retryAt:
                Date.now() + Math.min(60000, 2000 * 2 ** Math.min(attempts, 5)),
            };
          }
        }
        await counterStore<void>(['offline-queue'], 'readwrite', (tx) => {
          tx.objectStore('offline-queue').put(next, [
            ...partition,
            sale.transactionId,
          ]);
        });
        if (next.state === 'synchronized') synchronized = true;
        if (next.state === 'pending') break;
      }
      if ((synchronized || refreshInventory) && navigator.onLine) {
        const key = localOfflineKey();
        const storedManifest =
          key &&
          (await verifyCounterWorkspace(stored.signed, key, device).catch(
            () => undefined,
          ));
        if (!key) return;
        if (storedManifest?.snapshotOnly) {
          const signed = await api<SignedCounterWorkspace>(
            'offline_workspace',
            gatewayArgs(device),
          );
          await refreshSettledSnapshot(device, signed, key);
        }
        if (
          !storedManifest?.options.some(
            (option) => option.paymentMethod === 'card',
          ) &&
          !(await readOfflineSales(partition)).some(
            ({ entry }) => entry.state === 'pending',
          )
        ) {
          const signed = await api<SignedCounterWorkspace>(
            'offline_initialize',
            {
              organization_id: device.organizationId,
              branch_id: device.branchId,
              installation_id: device.installationId,
              device_secret: device.deviceSecret,
            },
          );
          const { leaseId } = JSON.parse(signed.payload) as { leaseId: string };
          await initializeRegister({ ...device, leaseId }, signed, key);
        }
      }
    },
  );
}

export function useOfflineRegister(employeeId?: string) {
  const enabled = !!localOfflineKey();
  const currentEmployee = useRef(employeeId);
  currentEmployee.current = employeeId;
  const [connection, setConnection] = useState<BackendConnection>('checking');
  const [register, setRegister] = useState<OfflineRegister>();
  const [rows, setRows] = useState<
    Awaited<ReturnType<typeof readOfflineSales>>
  >([]);
  const [syncing, setSyncing] = useState(false);
  const scopedRegister =
    register?.enrollment.employeeId === employeeId ? register : undefined;
  async function refresh() {
    const key = localOfflineKey();
    if (!key || !employeeId) return;
    const stored = await readEnrollment(employeeId);
    if (stored?.enrollment.employeeId === employeeId) {
      const e = stored.enrollment;
      const savedRows = await readOfflineSales([
        e.organizationId,
        e.branchId,
        e.employeeId,
        e.installationId,
      ]);
      if (currentEmployee.current === employeeId) setRows(savedRows);
    }
    const restored = await restoreRegister(employeeId, key).catch(
      () => undefined,
    );
    if (currentEmployee.current === employeeId) setRegister(restored);
  }
  useEffect(() => {
    setRegister(undefined);
    setRows([]);
    if (!employeeId) return;
    let active = true;
    const load = () => {
      void refresh().catch(() => {
        if (active) setRegister(undefined);
      });
    };
    if (enabled) load();
    const stop = watchCounterConnection({
      onStatus: setConnection,
      probe: async (signal) => {
        const response = await fetch(
          config.url + '/rest/v1/products?select=id&limit=1',
          { headers: { apikey: config.key }, cache: 'no-store', signal },
        );
        return response.ok;
      },
    });
    return () => {
      active = false;
      stop();
    };
  }, [employeeId, enabled]);
  useEffect(() => {
    if (!employeeId || !enabled || connection !== 'online') return;
    let running = false;
    let refreshAfter = 0;
    let active = true;
    const replay = async () => {
      if (running || document.hidden) return;
      running = true;
      setSyncing(true);
      try {
        const refreshInventory = Date.now() >= refreshAfter;
        if (refreshInventory) refreshAfter = Date.now() + 30000;
        await synchronize(employeeId, refreshInventory);
        if (active) await refresh();
      } catch {
        /* Preserve durable rows for the next attempt. */
      } finally {
        running = false;
        if (active) setSyncing(false);
      }
    };
    void replay();
    const timer = setInterval(replay, 5000);
    document.addEventListener('visibilitychange', replay);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', replay);
    };
  }, [connection, employeeId, enabled]);
  const disconnected = connection === 'offline' || connection === 'unavailable';
  return {
    enabled,
    connection,
    syncing,
    register: scopedRegister,
    disconnected,
    pending: scopedRegister
      ? rows.filter((row) => row.entry.state === 'pending').length
      : 0,
    attention: scopedRegister
      ? rows.filter((row) => row.entry.state === 'requires_attention').length
      : 0,
    receipts: scopedRegister ? rows : [],
    saveCart: (lines: CounterLine[], method: Tender) =>
      scopedRegister
        ? writeOfflineCart(scopedRegister, lines, method)
        : Promise.reject(new Error('OFFLINE_WORKSPACE_NOT_INITIALIZED')),
    async initializeAutomatically(scope: {
      organizationId: string;
      branchId: string;
      branchName: string;
      currency: string;
    }) {
      const key = localOfflineKey();
      if (!key || !employeeId || connection !== 'online') return;
      const stored = await readEnrollment(employeeId);
      const previous = stored?.enrollment;
      if (
        previous &&
        (previous.organizationId !== scope.organizationId ||
          previous.branchId !== scope.branchId)
      )
        return;
      if (
        previous &&
        (await restoreRegister(employeeId, key).catch(() => undefined))
      ) {
        await refresh();
        return;
      }
      // Existing enrollments are replayed and upgraded under the sync lock.
      if (previous) return;
      const identity = await counterStore<{
        installationId: string;
        deviceSecret: string;
      }>(['metadata'], 'readwrite', (tx, finish) => {
        const store = tx.objectStore('metadata');
        const installation = store.get('installation-id');
        installation.onsuccess = () => {
          if (!installation.result) {
            tx.abort();
            return;
          }
          const credentialKey = 'offline-device-secret:' + employeeId;
          const credential = store.get(credentialKey);
          credential.onsuccess = () => {
            const deviceSecret =
              credential.result ??
              Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
                v.toString(16).padStart(2, '0'),
              ).join('');
            if (!credential.result) store.add(deviceSecret, credentialKey);
            finish({ installationId: installation.result, deviceSecret });
          };
        };
      });
      const signed = await api<SignedCounterWorkspace>('offline_initialize', {
        organization_id: scope.organizationId,
        branch_id: scope.branchId,
        installation_id: identity.installationId,
        device_secret: identity.deviceSecret,
      });
      const leaseId = (JSON.parse(signed.payload) as { leaseId: string })
        .leaseId;
      await initializeRegister(
        { ...scope, ...identity, leaseId, employeeId, employeeName: 'Cashier' },
        signed,
        key,
      );
      await refresh();
    },
    async initialize(device: DeviceEnrollment) {
      const key = localOfflineKey();
      if (!key || !employeeId || device.employeeId !== employeeId)
        throw new Error('FORBIDDEN');
      const signed = await api<SignedCounterWorkspace>(
        'offline_workspace',
        gatewayArgs(device),
      );
      await initializeRegister(device, signed, key);
      await refresh();
    },
    async sell(
      lines: CounterLine[],
      method: Tender,
      transactionId: string,
    ): Promise<OfflineReceiptSnapshot> {
      if (!scopedRegister || !disconnected)
        throw new Error('OFFLINE_WORKSPACE_NOT_INITIALIZED');
      const cartRevision = await writeOfflineCart(
        scopedRegister,
        lines,
        method,
      );
      const sale = await commitOfflineSale({
        partition: scopedRegister.partition,
        leaseId: scopedRegister.manifest.leaseId,
        cartRevision,
        transactionId,
        payment: { method, collected: true },
      });
      await refresh().catch(() => {});
      return {
        sale,
        branchName: scopedRegister.enrollment.branchName,
        employeeName: scopedRegister.enrollment.employeeName,
        currency: scopedRegister.enrollment.currency,
      };
    },
  };
}
export type OfflineRegisterController = ReturnType<typeof useOfflineRegister>;
