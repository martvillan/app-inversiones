// Archivos de la app: formato CSV, línea de control, tablas y la importación
// desde el Excel. Todo con datos inventados.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BOM, escribirCSV, decodificar, fechaCSV, leerCSV, leerFecha, leerNumero, numeroCSV, textoProblema } from '../src/datos/csv'
import { ARCHIVOS, COMISION_INICIAL, importarPlanilla, leerTablas, textoArchivo, type NombreArchivo, type TablasApp } from '../src/datos/tablas'
import { armarModelo, controlMovimientos, movimientosValidos } from '../src/modelo'
import { procesarPlanilla, type DatosPlanilla } from '../src/planilla'
import { RELLENO } from '../src/relleno'
import { leerHojas } from '../src/xlsx'
import { planillaPrototipo } from './navegador/simulacion'

describe('CSV', () => {
  it('escribe con BOM, «;», CRLF y la línea de control', () => {
    const t = escribirCSV(['a', 'b'], [['1', 'x'], ['2', 'y']])
    expect(t).toBe(`${BOM}a;b\r\n1;x\r\n2;y\r\nfin;2\r\n`)
  })
  it('ida y vuelta: tildes, «;», comas, comillas y saltos de línea', () => {
    const filas = [['Ñandú SA', 'con; punto y coma'], ['dice "hola"', 'dos\r\nlíneas'], ['coma, sí', ' espacios ']]
    const r = leerCSV(escribirCSV(['empresa', 'nota'], filas))
    expect(r.encabezado).toEqual(['empresa', 'nota'])
    expect(r.filas.map((f) => f.campos)).toEqual(filas)
    expect(r.problemas).toEqual([])
    expect(r.filas.map((f) => f.linea)).toEqual([2, 3, 5])
  })
  it('números con todos sus dígitos, coma decimal y sin miles', () => {
    for (const n of [0, 1, -3, 1234.56, 0.1 + 0.2, 1 / 3, 7280.123456789012, 1.5e-7, 2.5e21, 123456789.987654])
      expect(leerNumero(numeroCSV(n))).toBe(n)
    expect(numeroCSV(1234.56)).toBe('1234,56')
    expect(numeroCSV(1.5e-7)).toBe('0,00000015')
    expect(numeroCSV(null)).toBe('')
  })
  it('lectura tolerante: punto o coma decimal, miles, fechas, separador «,» y sin BOM', () => {
    expect(leerNumero('1234,5')).toBe(1234.5)
    expect(leerNumero('1234.5')).toBe(1234.5)
    expect(leerNumero('1.234,5')).toBe(1234.5)
    expect(leerNumero('1,234.5')).toBe(1234.5)
    expect(leerNumero('')).toBeNull()
    expect(leerNumero('abc')).toBeNaN()
    expect(leerFecha('05/03/2026')).toBe('2026-03-05')
    expect(leerFecha('5/3/2026')).toBe('2026-03-05')
    expect(leerFecha('2026-03-05')).toBe('2026-03-05')
    expect(leerFecha('31/02/2026')).toBeNull()
    expect(fechaCSV('2026-03-05')).toBe('05/03/2026')
    const r = leerCSV('a,b\n1,"x, y"\nfin,1\n')
    expect(r.filas.map((f) => f.campos)).toEqual([['1', 'x, y']])
    expect(r.problemas).toEqual([])
  })
  it('decodifica UTF-8 y, si no lo es, Windows-1252 (CSV guardado por Excel)', () => {
    expect(decodificar(new TextEncoder().encode('ñandú'))).toBe('ñandú')
    expect(decodificar(new Uint8Array([0xf1, 0x61, 0x6e, 0x64, 0xfa]))).toBe('ñandú')
  })
})

describe('línea de control', () => {
  const bien = escribirCSV(['ticker'], [['AAA'], ['BBB'], ['CCC']])
  it('bien: sin problemas', () => {
    expect(leerCSV(bien).problemas).toEqual([])
  })
  it('falta (archivo cortado)', () => {
    const r = leerCSV(bien.slice(0, bien.indexOf('fin')))
    expect(r.problemas).toEqual([{ tipo: 'falta' }])
    expect(r.filas).toHaveLength(3)
    expect(textoProblema(r.problemas[0])).toContain('falta la línea de control')
  })
  it('la cantidad no coincide (se borró una fila a mano)', () => {
    const r = leerCSV(bien.replace('BBB\r\n', ''))
    expect(r.problemas).toEqual([{ tipo: 'cantidad', dice: 3, hay: 2 }])
    expect(textoProblema(r.problemas[0])).toBe('la línea de control dice 3 filas y hay 2')
  })
  it('restos después de la línea de control: líneas viejas repetidas, se ignoran', () => {
    // Otra app guardó la versión nueva (más corta) encima de la vieja sin acortar el archivo.
    const vieja = escribirCSV(['ticker'], [['AAA'], ['BBB'], ['CCC'], ['DDD'], ['EEE']])
    const nueva = escribirCSV(['ticker'], [['AAA'], ['CCC']])
    const mezcla = nueva + vieja.slice(nueva.length)
    const r = leerCSV(mezcla)
    expect(r.filas.map((f) => f.campos[0])).toEqual(['AAA', 'CCC'])
    expect(r.problemas).toEqual([{ tipo: 'restos', lineas: 3 }])
    expect(textoProblema(r.problemas[0])).toMatch(/^hay 3 líneas después de la línea de control/)
  })
  it('restos que además repiten una línea de control vieja', () => {
    const r = leerCSV(`${escribirCSV(['ticker'], [['AAA']])}BBB\r\nfin;2\r\n`)
    expect(r.filas.map((f) => f.campos[0])).toEqual(['AAA'])
    expect(r.problemas).toEqual([{ tipo: 'restos', lineas: 2 }])
  })
})

const tablasDe = (t: TablasApp) => leerTablas(Object.fromEntries(ARCHIVOS.map((n) => [n, textoArchivo(n, t)])) as Record<NombreArchivo, string>)
const sinFila = (d: DatosPlanilla) => movimientosValidos(d).map(({ fila: _, ...m }) => m)

async function datosExcel(bytes: Uint8Array) {
  return procesarPlanilla((await leerHojas(bytes)).hojas)
}

describe('importar desde el Excel', () => {
  it('los mismos movimientos (y en el mismo orden), catálogo y relleno que el Excel', async () => {
    const excel = await datosExcel(planillaPrototipo())
    const imp = importarPlanilla(excel)
    const leido = tablasDe(imp.tablas)
    expect(leido.datos.errores).toEqual([])
    expect(leido.control).toEqual({})
    expect(sinFila(leido.datos)).toEqual(sinFila(excel))
    expect(movimientosValidos(leido.datos).length).toBe(imp.tablas.movimientos.length)
    // Mismos totales: el modelo armado con lo importado y con el Excel coinciden.
    const entrada = { precios: undefined, historial: new Map(), serieCCL: [], hoy: '2026-12-20' }
    const a = armarModelo({ ...entrada, datos: excel })
    const b = armarModelo({ ...entrada, datos: leido.datos })
    // (sin el número de fila: en el Excel es la fila de la hoja; en el CSV, la línea del archivo)
    const sinFilas = (x: unknown) => JSON.parse(JSON.stringify(x, (k, v) => (k === 'fila' ? undefined : v instanceof Map ? [...v] : v)))
    expect(sinFilas(b.ahora)).toEqual(sinFilas(a.ahora))
    expect(sinFilas(b.ahora).posiciones.length).toBeGreaterThan(5)
    expect([...b.catalogo]).toEqual([...a.catalogo])
    // Sin hoja «Relleno»: la lista fija, escrita en relleno.csv.
    expect(excel.relleno).toBeNull()
    expect(leido.tablas.relleno).toEqual([...RELLENO])
    expect(leido.tablas.ajustes.comisionPct).toBe(COMISION_INICIAL)
    expect(imp.descartados).toEqual([])
  })

  it('las compras a cero pasan a «Ratio» con el ratio nuevo, y vuelven a ser compras a cero al leer', async () => {
    const excel = await datosExcel(planillaPrototipo())
    const imp = importarPlanilla(excel)
    const ratios = imp.tablas.movimientos.filter((m) => m.operacion === 'Ratio')
    expect(ratios.length).toBe(imp.ratios)
    expect(ratios.length).toBeGreaterThan(0)
    for (const r of ratios) {
      expect(r.precio).toBeNull()
      expect(r.cantidad).toBeGreaterThan(0)
      expect(r.ratioNuevo).toBeGreaterThan(0)
    }
    const texto = textoArchivo('movimientos.csv', imp.tablas)
    expect(texto).toContain(';Ratio;')
    expect(texto.split('\r\n')[0]).toBe(`${BOM}id;fecha;operacion;ticker;cantidad;precio_ars;comision_ars;ccl;dividendo_usd;ratio_nuevo`)
    expect(texto.trimEnd().split('\r\n').at(-1)).toBe(`fin;${imp.tablas.movimientos.length}`)
  })

  it('las filas con error no se importan y se listan con el motivo', async () => {
    const excel = await datosExcel(new Uint8Array(readFileSync('ejemplo/cartera-ejemplo-con-errores.xlsx')))
    const imp = importarPlanilla(excel)
    expect(imp.descartados.length).toBeGreaterThan(0)
    expect(imp.descartados.every((c) => c.motivo)).toBe(true)
    const leido = tablasDe(imp.tablas)
    expect(sinFila(leido.datos)).toEqual(sinFila(excel))
    expect(imp.tablas.movimientos.length).toBe(movimientosValidos(excel).length)
    // Un papel con ratio inválido se importa sin ratio y sigue con error.
    expect(leido.datos.errores.every((e) => e.hoja === 'catalogo.csv' && e.columna === 'ratio')).toBe(true)
  })
})

describe('leer las tablas', () => {
  const base: TablasApp = {
    movimientos: [
      { id: 'm1', fecha: '2026-03-05', operacion: 'Compra', ticker: 'AAA', cantidad: 10, precio: 1500.5, comision: 120.04, ccl: 1200, dividendo: null, ratioNuevo: null },
      { id: 'm2', fecha: '2026-04-01', operacion: 'Ratio', ticker: 'AAA', cantidad: 10, precio: null, comision: null, ccl: null, dividendo: null, ratioNuevo: 20 },
      { id: 'm3', fecha: '2026-05-01', operacion: 'Dividendo', ticker: 'AAA', cantidad: null, precio: null, comision: null, ccl: null, dividendo: 1.25, ratioNuevo: null },
    ],
    catalogo: [{ ticker: 'AAA', empresa: 'Empresa Inventada; SA', sector: 'Industria', pais: 'United States', ratio: 20 }],
    relleno: ['BBB', 'CCC'],
    ajustes: { comisionPct: 0.8 },
  }
  it('ida y vuelta exacta', () => {
    const r = tablasDe(base)
    expect(r.tablas).toEqual(base)
    expect(r.datos.errores).toEqual([])
    const ratio = r.datos.movimientos[1]
    expect([ratio.operacion, ratio.precio, ratio.montoARS, ratio.cantidad]).toEqual(['Compra', 0, 0, 10])
    expect(controlMovimientos(r.datos).map((c) => c.estado)).toEqual(['usada', 'usada', 'usada'])
  })
  it('valida cada fila: el error dice archivo, línea y columna', () => {
    const textos = Object.fromEntries(ARCHIVOS.map((n) => [n, textoArchivo(n, base)])) as Record<NombreArchivo, string>
    textos['movimientos.csv'] = textos['movimientos.csv'].replace('05/03/2026;Compra;AAA;10', '31/02/2026;Compra;ZZZ;-1').replace('m3;', 'm1;')
    const r = leerTablas(textos)
    expect(r.datos.errores.map((e) => `${e.hoja}:${e.fila}:${e.columna}: ${e.mensaje}`)).toEqual([
      'movimientos.csv:2:fecha: Fecha inválida: "31/02/2026" (usar dd/mm/aaaa).',
      'movimientos.csv:2:ticker: ZZZ no está en el Catálogo.',
      'movimientos.csv:2:cantidad: Debe ser mayor que 0 (vale -1).',
      'movimientos.csv:4:id: Id repetido: m1 ya está en la línea 2.',
    ])
    expect(controlMovimientos(r.datos).map((c) => c.estado)).toEqual(['descartada', 'usada', 'descartada'])
  })
  it('falta un archivo o una columna', () => {
    const r = leerTablas({ 'catalogo.csv': textoArchivo('catalogo.csv', base), 'movimientos.csv': `${BOM}id;fecha\r\nfin;0\r\n` })
    expect(r.datos.errores.map((e) => e.mensaje)).toEqual([expect.stringMatching(/^Faltan columnas en el encabezado: operacion, ticker/)])
    expect(r.datos.relleno).toBeNull()
    expect(r.tablas.ajustes.comisionPct).toBe(COMISION_INICIAL)
    const sin = leerTablas({ 'catalogo.csv': textoArchivo('catalogo.csv', base) })
    expect(sin.datos.errores.map((e) => e.mensaje)).toEqual(['Falta el archivo movimientos.csv en la carpeta.'])
  })
  it('informa la línea de control de cada archivo e ignora los restos', () => {
    const textos = Object.fromEntries(ARCHIVOS.map((n) => [n, textoArchivo(n, base)])) as Record<NombreArchivo, string>
    textos['relleno.csv'] += 'VIEJO\r\nfin;3\r\n'
    const r = leerTablas(textos)
    expect(r.control).toEqual({ 'relleno.csv': [{ tipo: 'restos', lineas: 2 }] })
    expect(r.tablas.relleno).toEqual(['BBB', 'CCC'])
  })
})
