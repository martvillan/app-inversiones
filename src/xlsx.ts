import leerExcel from 'read-excel-file/universal'
import type { Hoja } from './planilla'

/** Lee todas las hojas del .xlsx (solo lectura, en memoria). */
export async function leerHojas(bytes: Uint8Array): Promise<Map<string, Hoja>> {
  const hojas = await leerExcel(bytes, { trim: true })
  const mapa = new Map<string, Hoja>()
  for (const h of hojas) mapa.set(h.sheet, h.data as Hoja)
  return mapa
}
