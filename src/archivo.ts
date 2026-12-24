// Lectura del .xlsx para importarlo, SOLO LECTURA.
// La app nunca pide permiso de escritura ni escribe en el Excel: solo lo lee
// para importarlo (Ajustes › Importar desde Excel).
import * as db from './db'
import { diagnosticar } from './diagnostico'
import { procesarPlanilla, type DatosPlanilla } from './planilla'
import { descripcion, ErrorXlsx, leerHojas, type Lector } from './xlsx'
import { analizarZip } from './zip'

/** Error de lectura con el diagnóstico para mostrar y copiar. */
export class ErrorLectura extends Error {
  constructor(
    readonly original: unknown,
    readonly diagnostico: string,
  ) {
    super(original instanceof ErrorXlsx ? original.message : descripcion(original))
    this.name = 'ErrorLectura'
  }
}

const CLAVE_DATOS = 'archivo-datos'

export interface LecturaGuardada {
  nombreArchivo: string
  /** Momento en que la app leyó el archivo (ms). */
  leidoEn: number
  /** Fecha de modificación del archivo según el sistema (ms). */
  modificadoEn: number
  datos: DatosPlanilla
  /** Qué camino leyó el archivo (las lecturas viejas no lo tienen). */
  lector?: Lector
  /** Si se usó el respaldo: diagnóstico del primer intento fallido. */
  diagnosticoRespaldo?: string
  /** Bytes de restos de una versión anterior al final del archivo. */
  restosAlFinal?: number
}

export const soportaAPI = (): boolean => typeof window.showOpenFilePicker === 'function'

/**
 * Elige un Excel para importar: no se guarda el acceso ni cambia la planilla
 * que usa la app. null si se canceló.
 */
export async function elegirExcelParaImportar(): Promise<File | null> {
  try {
    const [h] = await window.showOpenFilePicker!({
      multiple: false,
      id: 'planilla-cedears',
      types: [{ description: 'Planilla de Excel (.xlsx)', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }],
    })
    return await h.getFile()
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null
    throw e
  }
}

/**
 * Lee y valida el Excel elegido para importar (con `guardar`, guarda la
 * copia en IndexedDB). Los bytes se leen una sola vez, así el diagnóstico describe
 * exactamente lo que recibió la librería.
 */
export async function procesarArchivo(archivo: File, guardar = true): Promise<LecturaGuardada> {
  let bytes: Uint8Array | null = null
  let datos: DatosPlanilla
  let lector: Lector
  let diagnosticoRespaldo: string | undefined
  let restosAlFinal: number | undefined
  try {
    bytes = new Uint8Array(await archivo.arrayBuffer())
    const r = await conLimiteDeTiempo(leerHojas(bytes), LIMITE_LECTURA_MS)
    datos = procesarPlanilla(r.hojas)
    lector = r.lector
    if (r.lector !== 'read-excel-file') {
      diagnosticoRespaldo = await diagnosticoCompleto(archivo, bytes, r.errorPrimerIntento)
    }
    restosAlFinal = r.sobrantes || undefined
  } catch (e) {
    throw new ErrorLectura(e, await diagnosticoCompleto(archivo, bytes, e))
  }
  const lectura: LecturaGuardada = {
    nombreArchivo: archivo.name,
    leidoEn: Date.now(),
    modificadoEn: archivo.lastModified,
    datos,
    lector,
    diagnosticoRespaldo,
    restosAlFinal,
  }
  if (guardar) await db.guardar(CLAVE_DATOS, lectura)
  return lectura
}

const LIMITE_LECTURA_MS = 30_000

/** Para que una lectura colgada termine en un error con diagnóstico. */
function conLimiteDeTiempo<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`la lectura no terminó en ${ms / 1000} s`)), ms)
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    )
  })
}

/** Diagnóstico con SHA-256 y la estructura del zip (entrada por entrada, sin contenido). */
async function diagnosticoCompleto(archivo: File, bytes: Uint8Array | null, error: unknown): Promise<string> {
  let sha256: string | undefined
  let zip: string | undefined
  if (bytes) {
    try {
      const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource))
      sha256 = Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('')
    } catch (e) {
      sha256 = `no disponible (${descripcion(e)})`
    }
    try {
      zip = await analizarZip(bytes)
    } catch (e) {
      zip = `no se pudo analizar (${descripcion(e)})`
    }
  }
  return diagnosticar(archivo, bytes, error, navigator.userAgent, Date.now(), { sha256, zip })
}

/** La última planilla que leyó la app cuando todavía mostraba el Excel (versiones anteriores), para importarla. */
export async function ultimaLectura(): Promise<LecturaGuardada | undefined> {
  return db.leer<LecturaGuardada>(CLAVE_DATOS)
}
