import { initializeSecureStorage } from '../../src/utils/SecureStorage';

let installed = false;

export async function ensureTestSecureStorage(): Promise<void> {
  if (installed) return;
  installed = true;
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); }
    }
  });

  const records = new Map<string, unknown>();
  let signingStoreCreated = false;
  const signingStore = {
    get: (key: string) => {
      const request: { result?: unknown; onsuccess?: () => void; onerror?: () => void } = { result: records.get(key) };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    },
    put: (value: unknown, key: string) => {
      records.set(key, value);
    }
  };
  const database = {
    objectStoreNames: { contains: () => signingStoreCreated },
    createObjectStore: () => {
      signingStoreCreated = true;
      return signingStore;
    },
    transaction: () => {
      const transaction: { objectStore: () => typeof signingStore; oncomplete?: () => void; onerror?: () => void } = {
        objectStore: () => signingStore
      };
      queueMicrotask(() => transaction.oncomplete?.());
      return transaction;
    },
    close: () => {}
  };
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: {
      open: () => {
        const request: { result: typeof database; onupgradeneeded?: () => void; onsuccess?: () => void; onerror?: () => void } = { result: database };
        queueMicrotask(() => {
          request.onupgradeneeded?.();
          request.onsuccess?.();
        });
        return request;
      }
    }
  });

  await initializeSecureStorage();
  delete (globalThis as unknown as { localStorage?: Storage }).localStorage;
  delete (globalThis as unknown as { indexedDB?: IDBFactory }).indexedDB;
}

export const installTestSecureStorage = ensureTestSecureStorage;
