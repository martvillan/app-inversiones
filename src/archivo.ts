// Acceso al .xlsx con la File System Access API, SOLO LECTURA.
// La app nunca pide permiso de escritura ni escribe en el archivo.
import * as db from './db'
import { diagnosticar } from './diagnostico'
import { procesarPlanilla, type DatosPlanilla } from './planilla'
import { leerHojas } from './xlsx'

/** Error de lectura con el diagnóstico para mostrar y copiar. */
export class ErrorLectura extends Error {
  constructor(
    readonly original: unknown,
    readonly diagnostico: string,
  ) {
    super(original instanceof Error || original instanceof DOMException ? `${original.name}: ${original.message}` : String(original))
    this.name = 'ErrorLectura'
  }
}

const CLAVE_HANDLE = 'archivo-handle'
const CLAVE_DATOS = 'archivo-datos'

export interface LecturaGuardada {
  nombreArchivo: string
  /** Momento en que la app leyó el archivo (ms). */
  leidoEn: number
  /** Fecha de modificación del archivo según el sistema (ms). */
  modificadoEn: number
  datos: DatosPlanilla
}

export type EstadoPermiso = 'concedido' | 'hay-que-pedir' | 'denegado' | 'sin-archivo'

export const soportaAPI = (): boolean => typeof window.showOpenFilePicker === 'function'

export async function elegirArchivo(): Promise<FileSystemFileHandle | null> {
  if (!window.showOpenFilePicker) throw new Error('Este navegador no soporta showOpenFilePicker.')
  try {
    const [h] = await window.showOpenFilePicker({
      multiple: false,
      id: 'planilla-cedears',
      types: [
        {
          description: 'Planilla de Excel (.xlsx)',
          accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] },
        },
      ],
    })
    await db.guardar(CLAVE_HANDLE, h)
    return h
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null // canceló
    throw e
  }
}

export async function handleGuardado(): Promise<FileSystemFileHandle | undefined> {
  return db.leer<FileSystemFileHandle>(CLAVE_HANDLE)
}

export async function olvidarArchivo(): Promise<void> {
  await db.borrar(CLAVE_HANDLE)
}

export async function estadoPermiso(h: FileSystemFileHandle | undefined): Promise<EstadoPermiso> {
  if (!h) return 'sin-archivo'
  if (!h.queryPermission) return 'concedido' // navegadores sin este método: se intenta leer
  const p = await h.queryPermission({ mode: 'read' })
  return p === 'granted' ? 'concedido' : p === 'prompt' ? 'hay-que-pedir' : 'denegado'
}

/** Debe llamarse desde un toque del usuario (botón "Permitir acceso"). */
export async function pedirPermiso(h: FileSystemFileHandle): Promise<EstadoPermiso> {
  if (!h.requestPermission) return 'concedido'
  const p = await h.requestPermission({ mode: 'read' })
  return p === 'granted' ? 'concedido' : p === 'prompt' ? 'hay-que-pedir' : 'denegado'
}

/** Lee un archivo con el handle guardado (navegadores con showOpenFilePicker). */
export async function leerArchivo(h: FileSystemFileHandle): Promise<LecturaGuardada> {
  let archivo: File
  try {
    archivo = await h.getFile()
  } catch (e) {
    throw new ErrorLectura(e, diagnosticar(null, null, e, navigator.userAgent, Date.now()))
  }
  return procesarArchivo(archivo)
}

/**
 * Lee, valida y guarda la copia en IndexedDB. Lo usan los dos caminos:
 * el handle guardado y el <input type="file"> de los demás navegadores.
 * Los bytes se leen una sola vez, así el diagnóstico describe
 * exactamente lo que recibió la librería.
 */
export async function procesarArchivo(archivo: File): Promise<LecturaGuardada> {
  let bytes: Uint8Array | null = null
  let datos: DatosPlanilla
  try {
    bytes = new Uint8Array(await archivo.arrayBuffer())
    datos = procesarPlanilla(await leerHojas(bytes))
  } catch (e) {
    throw new ErrorLectura(e, diagnosticar(archivo, bytes, e, navigator.userAgent, Date.now()))
  }
  const lectura: LecturaGuardada = {
    nombreArchivo: archivo.name,
    leidoEn: Date.now(),
    modificadoEn: archivo.lastModified,
    datos,
  }
  await db.guardar(CLAVE_DATOS, lectura)
  return lectura
}

export async function ultimaLectura(): Promise<LecturaGuardada | undefined> {
  return db.leer<LecturaGuardada>(CLAVE_DATOS)
}
