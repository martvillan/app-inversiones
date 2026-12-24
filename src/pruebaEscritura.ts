// Prueba TEMPORAL: ¿este navegador permite que la app escriba un archivo del
// usuario? Solo usa un archivo de prueba que el usuario crea o elige; nunca
// la planilla (.xlsx) ni otro archivo con datos. Escribe texto inventado.
import { handleGuardado } from './archivo'
import * as db from './db'

const CLAVE = 'prueba-escritura'
export const ENCABEZADO = 'linea,vuelta,texto'
const TIPOS = [{ description: 'Texto CSV', accept: { 'text/csv': ['.csv'], 'text/plain': ['.txt'] } }]

/** Contenido inventado: encabezado y `n` líneas (con tildes, para probar UTF-8). */
export function lineasPrueba(n: number, vuelta: number): string {
  const l = [ENCABEZADO]
  for (let i = 1; i <= n; i++) l.push(`${i},${vuelta},Prueba de escritura · línea ${i} de ${n} · ñandú`)
  return l.join('\n') + '\n'
}

const bytes = (s: string) => new TextEncoder().encode(s).length

/** null si el texto leído y su tamaño en bytes son exactamente los esperados; si no, qué difiere. */
export function diferencia(esperado: string, leido: string, tamano: number): string | null {
  const b = bytes(esperado)
  if (leido === esperado && tamano === b) return null
  const e = esperado.split('\n')
  const r = leido.split('\n')
  const i = e.findIndex((x, k) => x !== r[k])
  const linea = i >= 0 ? `; primera línea distinta: ${i + 1}` : r.length > e.length ? `; sobran ${r.length - e.length} líneas al final` : ''
  return `se esperaban ${b} bytes (${e.length - 1} líneas) y se leyeron ${tamano} bytes (${Math.max(0, r.length - 1)} líneas)${linea}`
}

export const textoError = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e))

/** Motivo para no usar un archivo elegido, o null si se puede usar. */
export async function motivoRechazo(h: FileSystemFileHandle, contenido: string): Promise<string | null> {
  if (/\.xlsx$/i.test(h.name)) return `«${h.name}» es una planilla .xlsx: no se usa para la prueba.`
  const planilla = await handleGuardado()
  if (planilla) {
    const misma = typeof h.isSameEntry === 'function' ? await h.isSameEntry(planilla) : h.name === planilla.name
    if (misma) return `«${h.name}» es la planilla cargada: no se usa para la prueba.`
  }
  if (contenido.length && !contenido.startsWith(ENCABEZADO))
    return `«${h.name}» no está vacío y no es de una prueba anterior: no se escribe en él para no pisar datos. Creá un CSV vacío.`
  return null
}

export type Metodo = 'nuevo' | 'existente'
export interface Paso {
  n: number
  nombre: string
  ok: boolean
  texto: string
}
export const NOMBRES = ['Crear el archivo', 'Escribir 1.000 líneas y releer', 'Escribir encima 10 líneas y releer', 'Cerrar, volver a abrir con el permiso guardado y releer']
export const METODOS: Record<Metodo, string> = {
  nuevo: 'crear archivo nuevo (showSaveFilePicker)',
  existente: 'archivo existente (showOpenFilePicker con permiso de escritura)',
}

async function escribir(h: FileSystemFileHandle, texto: string) {
  const w = await h.createWritable() // sin keepExistingData: empieza vacío
  await w.write(texto)
  await w.close()
}

async function releer(h: FileSystemFileHandle): Promise<{ texto: string; tamano: number }> {
  const f = await h.getFile()
  return { texto: await f.text(), tamano: f.size }
}

/**
 * Paso 1 por el método nuevo. Hay que llamarla directo desde el toque (sin
 * `await` antes): el selector necesita el gesto del usuario.
 * Devuelve el handle, o un error; `cancelado` si el usuario cerró el selector.
 */
export async function crearArchivo(): Promise<{ h: FileSystemFileHandle } | { error: string; cancelado: boolean }> {
  if (typeof window.showSaveFilePicker !== 'function') return { error: 'Este navegador no permite crear archivos (no tiene showSaveFilePicker).', cancelado: false }
  try {
    const h = await window.showSaveFilePicker({ suggestedName: 'prueba-escritura.csv', id: 'prueba-escritura', types: TIPOS })
    await db.guardar(CLAVE, h)
    return { h }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return { error: 'Cancelado.', cancelado: true }
    return { error: textoError(e), cancelado: false }
  }
}

/** Paso 1 por la alternativa: elegir un CSV existente y pedir permiso de escritura. Igual, directo desde el toque. */
export async function elegirExistente(): Promise<{ h: FileSystemFileHandle } | { error: string; cancelado: boolean }> {
  if (typeof window.showOpenFilePicker !== 'function') return { error: 'Este navegador no permite elegir archivos con permiso (no tiene showOpenFilePicker).', cancelado: false }
  try {
    const [h] = await window.showOpenFilePicker({ multiple: false, id: 'prueba-escritura', types: TIPOS })
    const rechazo = await motivoRechazo(h, (await releer(h)).texto)
    if (rechazo) return { error: rechazo, cancelado: false }
    const permiso = h.requestPermission ? await h.requestPermission({ mode: 'readwrite' }) : 'granted'
    if (permiso !== 'granted') return { error: `No se concedió el permiso de escritura (estado: ${permiso}).`, cancelado: false }
    await db.guardar(CLAVE, h)
    return { h }
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return { error: 'Cancelado.', cancelado: true }
    return { error: textoError(e), cancelado: false }
  }
}

/** Pasos 2 a 4 sobre el archivo ya creado o elegido. */
export async function pasosEscritura(h: FileSystemFileHandle, alPaso: (p: Paso) => void): Promise<void> {
  const largo = lineasPrueba(1000, 1)
  const corto = lineasPrueba(10, 2)
  const pasos: (() => Promise<string>)[] = [
    async () => {
      await escribir(h, largo)
      const r = await releer(h)
      const d = diferencia(largo, r.texto, r.tamano)
      if (d) throw new Error(`El contenido releído no coincide: ${d}.`)
      return `1.000 líneas, ${r.tamano} bytes.`
    },
    async () => {
      await escribir(h, corto)
      const r = await releer(h)
      const d = diferencia(corto, r.texto, r.tamano)
      if (d) throw new Error(`Quedaron restos o el contenido no coincide: ${d}.`)
      return `10 líneas, ${r.tamano} bytes, sin restos.`
    },
    async () => {
      const g = await db.leer<FileSystemFileHandle>(CLAVE)
      if (!g) throw new Error('No se encontró el archivo guardado.')
      let permiso = g.queryPermission ? await g.queryPermission({ mode: 'readwrite' }) : 'granted'
      const inicial = permiso
      if (permiso === 'prompt' && g.requestPermission) permiso = await g.requestPermission({ mode: 'readwrite' })
      if (permiso !== 'granted') throw new Error(`Permiso de escritura: ${permiso}.`)
      const r = await releer(g)
      const d = diferencia(corto, r.texto, r.tamano)
      if (d) throw new Error(`Al volver a abrirlo, el contenido no coincide: ${d}.`)
      return `Permiso guardado: ${inicial === 'granted' ? 'concedido' : `${inicial}, concedido al pedirlo`}. 10 líneas, ${r.tamano} bytes.`
    },
  ]
  let fallo = 0
  for (let i = 0; i < pasos.length; i++) {
    const n = i + 2
    if (fallo) {
      alPaso({ n, nombre: NOMBRES[n - 1], ok: false, texto: `No se hizo (falló el paso ${fallo}).` })
      continue
    }
    try {
      alPaso({ n, nombre: NOMBRES[n - 1], ok: true, texto: `OK. ${await pasos[i]()}` })
    } catch (e) {
      fallo = n
      alPaso({ n, nombre: NOMBRES[n - 1], ok: false, texto: textoError(e) })
    }
  }
}
