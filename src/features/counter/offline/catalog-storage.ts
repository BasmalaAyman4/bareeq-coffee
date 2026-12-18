export type CounterPartition = {
  organizationId: string;
  branchId: string;
  employeeId: string;
};

export function openCounterDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('bareeq-counter', 2);
    request.onupgradeneeded = (event) => {
      if (event.oldVersion < 1) {
        request.result.createObjectStore('metadata');
        request.result.createObjectStore('catalog', { keyPath: 'partition' });
      }
      if (event.oldVersion < 2) {
        request.result.createObjectStore('offline-workspaces');
        request.result.createObjectStore('offline-sales');
        const queue = request.result.createObjectStore('offline-queue');
        queue.createIndex('partition', 'partition');
      }
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () =>
      reject(new Error('Close other Bareeq tabs and retry local storage.'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

export async function saveCounterCatalog(
  scope: CounterPartition,
  catalog: { products: unknown[]; categories: unknown[] },
  capturedAt: number,
) {
  const db = await openCounterDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['metadata', 'catalog'], 'readwrite', {
        durability: 'strict',
      });
      tx.oncomplete = () => resolve();
      tx.onabort = () =>
        reject(tx.error ?? new Error('Local catalog write failed.'));
      const metadata = tx.objectStore('metadata');
      const device = metadata.get('installation-id');
      device.onsuccess = () => {
        // Installation identifier only. It is not a registered device credential.
        const deviceId = device.result ?? crypto.randomUUID();
        if (!device.result) metadata.add(deviceId, 'installation-id');
        const partition = [
          scope.organizationId,
          scope.branchId,
          scope.employeeId,
          deviceId,
        ];
        const store = tx.objectStore('catalog');
        const existing = store.get(partition);
        existing.onsuccess = () => {
          if (!existing.result || existing.result.capturedAt < capturedAt) {
            store.put({ partition, capturedAt, ...catalog });
          }
        };
      };
    });
  } finally {
    db.close();
  }
}
