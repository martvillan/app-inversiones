// Acceso al .xlsx con la File System Access API, SOLO LECTURA.
// La app nunca pide permiso de escritura ni escribe en el archivo.
import * as db from './db'
import { procesarPlanilla, type DatosPlanilla } from './planilla'
import { leerHojas } from './xlsx'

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

export async function leerArchivo(h: FileSystemFileHandle): Promise<LecturaGuardada> {
  const archivo = await h.getFile()
  const hojas = await leerHojas(archivo)
  const lectura: LecturaGuardada = {
    nombreArchivo: archivo.name,
    leidoEn: Date.now(),
    modificadoEn: archivo.lastModified,
    datos: procesarPlanilla(hojas),
  }
  await db.guardar(CLAVE_DATOS, lectura)
  return lectura
}

export async function ultimaLectura(): Promise<LecturaGuardada | undefined> {
  return db.leer<LecturaGuardada>(CLAVE_DATOS)
}
