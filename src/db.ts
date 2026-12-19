// IndexedDB mínimo: un almacén clave/valor. Todo queda en este navegador.

const NOMBRE_DB = 'app-inversiones'
const ALMACEN = 'kv'

let dbPromesa: Promise<IDBDatabase> | null = null

function abrir(): Promise<IDBDatabase> {
  if (!dbPromesa) {
    dbPromesa = new Promise((resolve, reject) => {
      const req = indexedDB.open(NOMBRE_DB, 1)
      req.onupgradeneeded = () => req.result.createObjectStore(ALMACEN)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return dbPromesa
}

export async function leer<T>(clave: string): Promise<T | undefined> {
  const db = await abrir()
  return new Promise((resolve, reject) => {
    const req = db.transaction(ALMACEN, 'readonly').objectStore(ALMACEN).get(clave)
    req.onsuccess = () => resolve(req.result as T | undefined)
    req.onerror = () => reject(req.error)
  })
}

export async function guardar(clave: string, valor: unknown): Promise<void> {
  const db = await abrir()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ALMACEN, 'readwrite')
    tx.objectStore(ALMACEN).put(valor, clave)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function borrar(clave: string): Promise<void> {
  const db = await abrir()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ALMACEN, 'readwrite')
    tx.objectStore(ALMACEN).delete(clave)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}
