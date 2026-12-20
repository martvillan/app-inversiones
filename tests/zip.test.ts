import { readFileSync } from 'node:fs'
import { strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { procesarPlanilla } from '../src/planilla'
import { leerHojas } from '../src/xlsx'
import { planillaGrande } from './generar'
import { armarZipSinCompresion, crc32, ErrorZip, leerZip } from '../src/zip'

const google = () => new Uint8Array(readFileSync('ejemplo/google-sheets-android.xlsx'))

it('crc32', () => {
  expect(crc32(strToU8('123456789'))).toBe(0xcbf43926)
})

describe('lector de respaldo (descompresor nativo)', () => {
  it('lee la planilla de Google Sheets y verifica tamaños y CRC', async () => {
    const e = await leerZip(google())
    expect(e).toHaveLength(15)
    expect(e.at(-1)?.nombre).toBe('[Content_Types].xml')
  })

  it('el zip rearmado sin compresión da los mismos datos con read-excel-file', async () => {
    const original = procesarPlanilla((await leerHojas(google())).hojas)
    const rearmado = armarZipSinCompresion(await leerZip(google()))
    const r = await leerHojas(rearmado)
    expect(r.lector).toBe('read-excel-file')
    expect(procesarPlanilla(r.hojas)).toEqual(original)
  })

  it('detecta un archivo cortado', async () => {
    await expect(leerZip(google().subarray(0, 4000))).rejects.toThrow(ErrorZip)
  })

  it('detecta contenido dañado por el CRC', async () => {
    const b = google()
    b[200] ^= 0xff // dentro de los datos comprimidos de la primera entrada
    await expect(leerZip(b)).rejects.toThrow(/CRC|descomprimir|tamaño/)
  })
})

describe('leerHojas', () => {
  it('usa read-excel-file cuando puede', async () => {
    expect((await leerHojas(google())).lector).toBe('read-excel-file')
  })

  it('un archivo cortado da error con la causa y la verificación del respaldo', async () => {
    const err = await leerHojas(google().subarray(0, 4000)).catch((e) => e)
    expect(err.name).toBe('ErrorXlsx')
    expect(err.message).toMatch(/Couldn't unzip.*causa/)
    expect(err.respaldo).toBeInstanceOf(ErrorZip)
  })

  it('lee planillas con hojas de más de 512 KB (antes fflate usaba un Web Worker)', async () => {
    const grande = planillaGrande()
    expect(grande.length).toBeGreaterThan(100_000)
    const r = await leerHojas(grande)
    expect(r.lector).toBe('read-excel-file')
    const d = procesarPlanilla(r.hojas)
    expect(d.movimientos).toHaveLength(6000)
    expect(d.errores).toEqual([])
  })
})
