// IndexedDB: todo queda en este navegador.
// - kv: clave/valor (archivo, precios de hoy, CCL histórico, cola de Tiingo).
// - historial: cierres diarios por ticker (clave: ticker).

const NOMBRE_DB = 'app-inversiones'
const VERSION = 2
export type Almacen = 'kv' | 'historial'

let dbPromesa: Promise<IDBDatabase> | null = null

function abrir(): Promise<IDBDatabase> {
  if (!dbPromesa) {
    dbPromesa = new Promise((resolve, reject) => {
      const req = indexedDB.open(NOMBRE_DB, VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
        if (!db.objectStoreNames.contains('historial')) db.createObjectStore('historial')
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
      req.onblocked = () => reject(new Error('La base de datos está abierta en otra pestaña con una versión anterior: cerrala y volvé a abrir la app.'))
    })
  }
  return dbPromesa
}

export async function leer<T>(clave: string, almacen: Almacen = 'kv'): Promise<T | undefined> {
  const db = await abrir()
  return new Promise((resolve, reject) => {
    const req = db.transaction(almacen, 'readonly').objectStore(almacen).get(clave)
    req.onsuccess = () => resolve(req.result as T | undefined)
    req.onerror = () => reject(req.error)
  })
}

export async function leerTodos<T>(almacen: Almacen): Promise<T[]> {
  const db = await abrir()
  return new Promise((resolve, reject) => {
    const req = db.transaction(almacen, 'readonly').objectStore(almacen).getAll()
    req.onsuccess = () => resolve(req.result as T[])
    req.onerror = () => reject(req.error)
  })
}

export async function guardar(clave: string, valor: unknown, almacen: Almacen = 'kv'): Promise<void> {
  const db = await abrir()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(almacen, 'readwrite')
    tx.objectStore(almacen).put(valor, clave)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function borrar(clave: string, almacen: Almacen = 'kv'): Promise<void> {
  const db = await abrir()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(almacen, 'readwrite')
    tx.objectStore(almacen).delete(clave)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}
