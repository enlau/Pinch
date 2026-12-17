export interface SnapshotRepository {
  read(key: string): Promise<unknown>
  write(key: string, value: string): Promise<void>
  remove(key: string): Promise<void>
}
const databaseName = 'pinch-drafts'
const legacyDatabaseName = 'requestcraft-drafts'

export function createIndexedDbRepository(): SnapshotRepository {
  async function transact<T>(
    name: string,
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(name, 1)
      let failed = false
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains('snapshots'))
          open.result.createObjectStore('snapshots')
      }
      open.onsuccess = () => {
        if (failed) open.result.close()
        else resolve(open.result)
      }
      open.onerror = () => reject(open.error)
      open.onblocked = () => {
        failed = true
        reject(new Error('Draft database is blocked by another page'))
      }
    })
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction('snapshots', mode)
      db.onversionchange = () => db.close()
      const request = action(tx.objectStore('snapshots'))
      tx.oncomplete = () => {
        db.close()
        resolve(request.result)
      }
      tx.onerror = tx.onabort = () => {
        db.close()
        reject(tx.error ?? new Error('Draft transaction failed'))
      }
    })
  }

  async function hasLegacyDatabase(): Promise<boolean> {
    if (typeof indexedDB.databases !== 'function') return true
    return (await indexedDB.databases()).some((database) => database.name === legacyDatabaseName)
  }

  return {
    read: async (key) => {
      const current = await transact(databaseName, 'readonly', (store) => store.get(key))
      if (current !== undefined || !(await hasLegacyDatabase())) return current

      const legacy = await transact(legacyDatabaseName, 'readonly', (store) => store.get(key))
      if (legacy !== undefined)
        await transact(databaseName, 'readwrite', (store) => store.put(legacy, key))
      return legacy
    },
    write: async (key, value) => {
      await transact(databaseName, 'readwrite', (store) => store.put(value, key))
    },
    remove: async (key) => {
      if (await hasLegacyDatabase())
        await transact(legacyDatabaseName, 'readwrite', (store) => store.delete(key))
      await transact(databaseName, 'readwrite', (store) => store.delete(key))
    },
  }
}
