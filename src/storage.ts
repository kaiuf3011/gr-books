// A backup of the open workbook in the browser's own database (IndexedDB), so that a crash or a closed tab loses nothing.
export interface Backup {
  name: string;
  savedAt: number;
  bytes: Uint8Array;
}

const DB = "gr-sheet";
const STORE = "backup";
const KEY = "current";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = f(tx.objectStore(STORE));
    tx.oncomplete = () => {
      db.close();
      resolve(req.result);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export const saveBackup = (b: Backup) => run("readwrite", (s) => s.put(b, KEY));
export const loadBackup = () => run<Backup | undefined>("readonly", (s) => s.get(KEY));
export const clearBackup = () => run("readwrite", (s) => s.delete(KEY));
