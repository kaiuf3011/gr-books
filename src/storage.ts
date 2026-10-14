// A backup of the open workbook in the browser's own database (IndexedDB), so that a crash or a closed tab loses nothing.
export interface Backup {
  name: string;
  savedAt: number;
  bytes: Uint8Array;
}

const DB = "gr-sheet";
const STORE = "backup";
const KEY = "current";

function openAt(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = version ? indexedDB.open(DB, version) : indexedDB.open(DB);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Opens the database; if another version of the program left one here without the store, the store is added. */
async function open(): Promise<IDBDatabase> {
  const db = await openAt();
  if (db.objectStoreNames.contains(STORE)) return db;
  const next = db.version + 1;
  db.close();
  return openAt(next);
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
