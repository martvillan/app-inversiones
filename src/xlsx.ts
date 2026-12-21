import leerExcel from 'read-excel-file/universal'
import type { Hoja } from './planilla'
import { armarZipSinCompresion, leerZipConInfo } from './zip'

export type Lector = 'read-excel-file' | 'respaldo nativo'

export interface ResultadoHojas {
  hojas: Map<string, Hoja>
  /** Qué camino leyó el archivo. */
  lector: Lector
  /** Error del primer intento, si se usó el respaldo. */
  errorPrimerIntento?: unknown
  /** Bytes de restos de una versión anterior al final del archivo (respaldo). */
  sobrantes?: number
}

/** Error de lectura que guarda también el error original de fflate y el del respaldo. */
export class ErrorXlsx extends Error {
  constructor(
    readonly original: unknown,
    readonly respaldo: unknown,
  ) {
    super(descripcion(original))
    this.name = 'ErrorXlsx'
  }
}

/** "Nombre: mensaje" más la causa encadenada (p. ej. el error de fflate). */
export function descripcion(e: unknown): string {
  const partes: string[] = []
  let actual: unknown = e
  for (let i = 0; actual && i < 4; i++) {
    if (actual instanceof Error || actual instanceof DOMException) {
      const codigo = (actual as { code?: unknown }).code
      partes.push(`${actual.name}: ${actual.message}${codigo !== undefined && codigo !== '' ? ` [code ${String(codigo)}]` : ''}`)
      actual = (actual as { cause?: unknown }).cause
    } else {
      partes.push(String(actual))
      break
    }
  }
  return partes.join(' ← causa: ')
}

async function conLibreria(bytes: Uint8Array): Promise<Map<string, Hoja>> {
  // worker: false → descompresión sincrónica con fflate (unzipSync).
  // Con worker, fflate crea un Web Worker desde una URL blob:, que la CSP del
  // sitio (worker-src 'self') bloquea: con entradas > 512 KB la lectura se
  // colgaba para siempre en el navegador (en Node no pasaba).
  const hojas = await leerExcel(bytes, { trim: true, worker: false })
  const mapa = new Map<string, Hoja>()
  for (const h of hojas) mapa.set(h.sheet, h.data as Hoja)
  return mapa
}

const esErrorDeZip = (e: unknown) =>
  !!e && typeof e === 'object' && ((e as { code?: unknown }).code === 'INVALID_ZIP' || /unzip/i.test(String((e as Error).message)))

/**
 * Lee todas las hojas del .xlsx (solo lectura, en memoria).
 * Primero con read-excel-file. Si no puede descomprimirlo, usa el lector
 * de respaldo (descompresor nativo del navegador, con verificación de CRC,
 * que también tolera restos de una versión anterior al final del archivo)
 * y le pasa a read-excel-file el mismo contenido sin comprimir.
 */
export async function leerHojas(bytes: Uint8Array): Promise<ResultadoHojas> {
  try {
    return { hojas: await conLibreria(bytes), lector: 'read-excel-file' }
  } catch (e) {
    if (!esErrorDeZip(e)) throw e
    let respaldo: Uint8Array
    let sobrantes: number
    try {
      const z = await leerZipConInfo(bytes)
      respaldo = armarZipSinCompresion(z.entradas)
      sobrantes = z.sobrantes
    } catch (e2) {
      throw new ErrorXlsx(e, e2)
    }
    return { hojas: await conLibreria(respaldo), lector: 'respaldo nativo', errorPrimerIntento: e, sobrantes }
  }
}
