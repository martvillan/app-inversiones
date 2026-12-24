import { readFileSync } from 'node:fs'
import { strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { procesarPlanilla } from '../src/planilla'
import { leerHojas } from '../src/xlsx'
import { planillaDe, planillaGrande, TITULOS_CAT, TITULOS_MOV, type Valor } from './generar'
import { analizarZip, armarZipSinCompresion, buscarFines, crc32, ErrorZip, leerZip } from '../src/zip'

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

describe('archivo sobrescrito sin acortar (restos de una versión anterior al final)', () => {
  // Una app de edición guarda una versión más corta encima de la anterior sin
  // truncar el archivo: al final quedan los bytes viejos, con su índice viejo.
  const filas = (n: number): Valor[][] => Array.from({ length: n }, (_, i) => ['05/03/2026', 1200, 'KO', 400 + i, 10, 0, 'Compra', ''])
  const cat: Valor[][] = [TITULOS_CAT, ['KO', 'Coca-Cola', '5:1', 'Consumo', 'EE.UU.']]
  const viejo = planillaDe([TITULOS_MOV, ...filas(300)], cat)
  const nuevo = planillaDe([TITULOS_MOV, ...filas(200)], cat)
  const mezcla = viejo.slice()
  mezcla.set(nuevo, 0)

  it('read-excel-file no puede; el respaldo lee la versión nueva e informa los bytes sobrantes', async () => {
    expect(buscarFines(mezcla)).toHaveLength(2)
    const r = await leerHojas(mezcla)
    expect(r.lector).toBe('respaldo nativo')
    expect(String(r.errorPrimerIntento)).toMatch(/Couldn't unzip/)
    expect(r.sobrantes).toBe(viejo.length - nuevo.length)
    const d = procesarPlanilla(r.hojas)
    expect(d.errores).toEqual([])
    expect(d.movimientos).toHaveLength(200)
  })

  it('el diagnóstico muestra las dos marcas, la entrada que falla con el índice viejo y los bytes sobrantes', async () => {
    const t = await analizarZip(mezcla)
    expect(t).toContain(`Marcas de fin de zip: 2 (en ${buscarFines(mezcla).reverse().map((x) => x.toLocaleString('es-AR')).join(', ')}).`)
    expect(t).toMatch(/xl\/worksheets\/sheet1\.xml — deflate, descriptor (sí|no), comprimido [\d.]+, sin comprimir [\d.]+, posición [\d.]+, entra en el archivo: sí — FALLA: .*← primera que falla/)
    expect(t).toContain(`Sobran ${(viejo.length - nuevo.length).toLocaleString('es-AR')} bytes al final (restos de una versión anterior).`)
    // Sin datos de la planilla: ni tickers ni montos.
    expect(t).not.toMatch(/KO|Coca/)
  })
})

it('analizarZip con un zip sano: una marca, todas las entradas correctas', async () => {
  const t = await analizarZip(google())
  expect(t).toMatch(/^Marcas de fin de zip: 1 \(en [\d.]+\)\./)
  expect(t).toContain('15 entradas, todas correctas')
  expect(t).toMatch(/\[Content_Types\]\.xml — deflate, descriptor sí, comprimido [\d.]+, sin comprimir [\d.]+, posición [\d.]+, entra en el archivo: sí — OK/)
  expect(t).not.toContain('Sobran')
})
