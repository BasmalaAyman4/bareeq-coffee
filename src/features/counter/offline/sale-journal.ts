import { openCounterDatabase } from './catalog-storage';
import type { Shortage } from '../inventory-availability';

export type OfflinePartition = [
  organizationId: string,
  branchId: string,
  employeeId: string,
  installationId: string,
];

type Payment = { method: 'cash' | 'card'; collected: true };
type CartLine = { optionId: string; quantity: number };

export type OfflineWorkspace = {
  leaseId: string;
  expiresAt: number;
  paymentMethods: Payment['method'][];
  options: Record<
    string,
    {
      name: string;
      priceMinor: number;
      recipeVersion: string;
      requirements: Record<string, string>;
    }
  >;
  // Exact integer millionths of the inventory base unit.
  remaining: Record<string, string>;
  ingredients?: Record<string, Pick<Shortage, 'name' | 'name_ar' | 'unit'>>;
  cart: CartLine[];
  cartRevision: string;
};

type SaleRequest = {
  partition: OfflinePartition;
  transactionId: string;
  leaseId: string;
  cartRevision: string;
  payment: Payment;
};

function micros(value: string): bigint {
  if (!/^\d{1,26}$/.test(value)) throw new Error('INVALID_INVENTORY_SNAPSHOT');
  return BigInt(value);
}

export class OfflineStockError extends Error {
  readonly shortages: Shortage[];

  constructor(shortages: Shortage[]) {
    super('OFFLINE_INSUFFICIENT_STOCK');
    this.shortages = shortages;
  }
}

function baseUnits(quantity: bigint) {
  return `${quantity / 1000000n}.${String(quantity % 1000000n).padStart(6, '0')}`;
}

export function projectOfflineSale(
  workspace: OfflineWorkspace,
  request: SaleRequest,
  now: number,
) {
  if (
    !Number.isFinite(workspace.expiresAt) ||
    now >= workspace.expiresAt ||
    request.leaseId !== workspace.leaseId
  )
    throw new Error('OFFLINE_LEASE_EXPIRED');
  if (
    !request.payment.collected ||
    !workspace.paymentMethods.includes(request.payment.method)
  )
    throw new Error('PAYMENT_NOT_CONFIRMED');
  if (workspace.cartRevision !== request.cartRevision || !workspace.cart.length)
    throw new Error('OFFLINE_CART_CHANGED');

  const remaining = { ...workspace.remaining };
  const required = new Map<string, bigint>();
  const shortages: Shortage[] = [];
  if (workspace.cart.length > 50) throw new Error('INVALID_OFFLINE_CART');
  let totalMinor = 0;
  const lines = workspace.cart.map(({ optionId, quantity }) => {
    const option =
      Object.hasOwn(workspace.options, optionId) && workspace.options[optionId];
    if (
      !option ||
      !option.recipeVersion ||
      !Object.keys(option.requirements).length
    )
      throw new Error('OFFLINE_RECIPE_MISSING');
    if (
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 99 ||
      !Number.isSafeInteger(option.priceMinor) ||
      option.priceMinor < 0
    )
      throw new Error('INVALID_OFFLINE_LINE');
    for (const [item, amount] of Object.entries(option.requirements)) {
      const requirement = micros(amount);
      if (!requirement) throw new Error('INVALID_INVENTORY_SNAPSHOT');
      required.set(
        item,
        (required.get(item) ?? 0n) + requirement * BigInt(quantity),
      );
    }
    totalMinor += option.priceMinor * quantity;
    if (!Number.isSafeInteger(totalMinor))
      throw new Error('INVALID_OFFLINE_TOTAL');
    return { optionId, quantity, ...option };
  });

  for (const [item, quantity] of required) {
    const available = micros(
      Object.hasOwn(remaining, item) ? remaining[item] : '0',
    );
    if (available < quantity) {
      shortages.push({
        item_id: item,
        name: item,
        unit: '',
        ...workspace.ingredients?.[item],
        available: baseUnits(available),
        required: baseUnits(quantity),
      });
    } else {
      remaining[item] = String(available - quantity);
    }
  }
  if (shortages.length) throw new OfflineStockError(shortages);
  return { remaining, lines, totalMinor };
}

export type OfflineSale = Pick<
  SaleRequest,
  'partition' | 'transactionId' | 'leaseId' | 'payment'
> & {
  receiptReference: string;
  createdAt: number;
  preparation: 'preparing';
  lines: ReturnType<typeof projectOfflineSale>['lines'];
  totalMinor: number;
};

/** Local transaction boundary. Callers still need cryptographically verified server enrollment. */
export async function commitOfflineSale(
  request: SaleRequest,
): Promise<OfflineSale> {
  if (
    !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(
      request.transactionId,
    )
  )
    throw new Error('INVALID_TRANSACTION_ID');

  const db = await openCounterDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(
        ['offline-workspaces', 'offline-sales', 'offline-queue'],
        'readwrite',
        { durability: 'strict' },
      );
      const workspaces = tx.objectStore('offline-workspaces');
      const sales = tx.objectStore('offline-sales');
      const queue = tx.objectStore('offline-queue');
      const key = [...request.partition, request.transactionId];
      const fingerprint = JSON.stringify([
        request.leaseId,
        request.cartRevision,
        request.payment.method,
        request.payment.collected,
      ]);
      let result: OfflineSale;
      let failure: unknown;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () =>
        reject(failure ?? tx.error ?? new Error('OFFLINE_SALE_NOT_SAVED'));

      const previous = sales.get(key);
      previous.onsuccess = () => {
        if (previous.result) {
          if (previous.result.fingerprint === fingerprint)
            result = previous.result.sale;
          else {
            failure = new Error('OFFLINE_IDEMPOTENCY_CONFLICT');
            tx.abort();
          }
          return;
        }

        const lookup = workspaces.get(request.partition);
        lookup.onsuccess = () => {
          try {
            const workspace: OfflineWorkspace | undefined = lookup.result;
            if (!workspace)
              throw new Error('OFFLINE_WORKSPACE_NOT_INITIALIZED');
            const now = Date.now();
            const { remaining, lines, totalMinor } = projectOfflineSale(
              workspace,
              request,
              now,
            );
            result = {
              partition: request.partition,
              transactionId: request.transactionId,
              leaseId: request.leaseId,
              payment: request.payment,
              createdAt: now,
              receiptReference: 'OFF-' + request.transactionId.toUpperCase(),
              preparation: 'preparing',
              lines,
              totalMinor,
            };
            sales.add({ fingerprint, sale: result }, key);
            queue.add(
              {
                partition: request.partition,
                transactionId: request.transactionId,
                state: 'pending',
                createdAt: now,
              },
              key,
            );
            workspaces.put(
              {
                ...workspace,
                remaining,
                cart: [],
                cartRevision: crypto.randomUUID(),
              },
              request.partition,
            );
          } catch (error) {
            failure = error;
            tx.abort();
          }
        };
      };
    });
  } finally {
    db.close();
  }
}
