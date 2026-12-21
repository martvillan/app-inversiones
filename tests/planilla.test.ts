import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { letraColumna, parsearFecha, parsearNumero, procesarPlanilla, type Hoja } from '../src/planilla'
import { leerHojas } from '../src/xlsx'
import { mediana } from '../src/precios'

const bytes = (ruta: string) => new Uint8Array(readFileSync(ruta))

describe('parsearFecha', () => {
  it('lee Date de Excel (medianoche UTC) sin correrse de día', () => {
    expect(parsearFecha(new Date(Date.UTC(2026, 0, 1)))).toBe('2026-01-01')
    expect(parsearFecha(new Date(Date.UTC(2026, 11, 31)))).toBe('2026-12-31')
  })
  it('lee texto día/mes/año', () => {
    expect(parsearFecha('05/03/2026')).toBe('2026-03-05')
    expect(parsearFecha('5/3/26')).toBe('2026-03-05')
    expect(parsearFecha('31/02/2026')).toBeNull()
    expect(parsearFecha('2026-03-05')).toBeNull()
  })
  it('lee números de serie de Excel', () => {
    expect(parsearFecha(46023)).toBe('2026-01-01')
  })
})

describe('parsearNumero', () => {
  it('acepta números y formato argentino', () => {
    expect(parsearNumero(12.5)).toBe(12.5)
    expect(parsearNumero('1.234,56')).toBe(1234.56)
    expect(parsearNumero('1.234')).toBe(1234)
    expect(parsearNumero('12.5')).toBe(12.5)
    expect(parsearNumero('0')).toBe(0)
    expect(parsearNumero('abc')).toBeNull()
  })
})

it('letraColumna', () => {
  expect(letraColumna(0)).toBe('A')
  expect(letraColumna(25)).toBe('Z')
  expect(letraColumna(26)).toBe('AA')
})

it('mediana', () => {
  expect(mediana([3, 1, 2])).toBe(2)
  expect(mediana([4, 1, 2, 3])).toBe(2.5)
  expect(mediana([0, -1])).toBeNull()
})

describe('planilla de ejemplo', () => {
  it('se lee sin errores', async () => {
    const d = procesarPlanilla((await leerHojas(bytes('ejemplo/cartera-ejemplo.xlsx'))).hojas)
    expect(d.errores).toEqual([])
    expect(d.catalogo.map((c) => c.ticker)).toEqual(['AAPL', 'KO', 'MSFT', 'VIST', 'BRK.B'])
    expect(d.movimientos).toHaveLength(6)
    expect(d.movimientos[0]).toMatchObject({ fecha: '2026-01-05', operacion: 'Compra', ticker: 'AAPL', cantidad: 40, montoARS: 1234567.89 })
    expect(d.movimientos[3]).toMatchObject({ operacion: 'Dividendo', montoUSD: 1.23, cantidad: null })
    expect(d.movimientos[4]).toMatchObject({ montoARS: 0, comisionARS: 0, conError: false })
    expect(d.movimientos[5].fecha).toBe('2026-12-31')
  })

  it('reporta cada error con hoja, fila y columna', async () => {
    const d = procesarPlanilla((await leerHojas(bytes('ejemplo/cartera-ejemplo-con-errores.xlsx'))).hojas)
    const e = d.errores.map((x) => `${x.hoja}|${x.fila}|${x.columna}`)
    expect(e).toContain('Movimientos|8|A (Fecha)')
    expect(e).toContain('Movimientos|9|C (Ticker)')
    expect(e).toContain('Movimientos|10|D (Cantidad)')
    expect(e).toContain('Movimientos|10|G (CCL)')
    expect(e).toContain('Movimientos|11|H (Monto USD)')
    expect(e).toContain('Movimientos|12|E (Monto ARS)')
    expect(e).toContain('Movimientos|12|F (Comisión ARS)')
    expect(e).toContain('Movimientos|13|B (Operación)')
    expect(e).toContain('Catálogo|7|A (Ticker)')
    expect(e).toContain('Catálogo|8|E (Ratio)')
    expect(e.some((x) => x.startsWith('Movimientos|14|'))).toBe(false)
    expect(d.movimientos.find((m) => m.fila === 14)).toMatchObject({
      fecha: '2026-08-05',
      operacion: 'Compra',
      ticker: 'KO',
      montoARS: 1234.56,
      ccl: 1250.5,
    })
    // El resto de los datos se muestra igual.
    expect(d.movimientos).toHaveLength(13)
    expect(d.catalogo).toHaveLength(7)
  })
})

it('un Dividendo exige Monto USD y una columna Moneda vieja se ignora', () => {
  const enc = ['Fecha', 'Operación', 'Ticker', 'Cantidad', 'Monto ARS', 'Comisión ARS', 'CCL', 'Moneda', 'Monto USD']
  const hojas = new Map<string, Hoja>([
    [
      'Movimientos',
      [
        enc,
        ['05/03/2026', 'Dividendo', 'KO', null, null, null, null, 'ARS', 3.5],
        ['06/03/2026', 'Dividendo', 'KO', null, 900, null, null, null, null],
      ],
    ],
    ['Catálogo', [['Ticker', 'Empresa', 'Sector', 'País', 'Ratio'], ['KO', 'Coca-Cola', 'Consumo', 'EE.UU.', 5]]],
  ])
  const d = procesarPlanilla(hojas)
  expect(d.movimientos[0]).toMatchObject({ operacion: 'Dividendo', montoUSD: 3.5, conError: false })
  expect(d.errores.map((e) => `${e.fila}|${e.columna}|${e.mensaje}`)).toEqual(['3|I (Monto USD)|Obligatorio.'])
})

it('avisa si faltan hojas o columnas', () => {
  const hojas = new Map<string, Hoja>([['Movimientos', [['Fecha', 'Ticker']]]])
  const d = procesarPlanilla(hojas)
  expect(d.errores.map((e) => e.mensaje).join(' ')).toMatch(/No existe la hoja "Catálogo"/)
  expect(d.errores.map((e) => e.mensaje).join(' ')).toMatch(/Faltan columnas.*Operación/)
})

describe('planilla editada con Google Sheets para Android', () => {
  const ruta = 'ejemplo/google-sheets-android.xlsx'

  it('tiene el formato de Google Sheets (flag 0x0808 y [Content_Types].xml al final)', () => {
    const b = readFileSync(ruta)
    // Encabezado local de la primera entrada: firma PK\x03\x04 y flag en el byte 6.
    expect(b.readUInt32LE(0)).toBe(0x04034b50)
    expect(b.readUInt16LE(6)).toBe(0x0808)
    // En el directorio central, [Content_Types].xml es la última entrada.
    const nombres: string[] = []
    for (let i = b.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); i >= 0; i = b.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), i + 4)) {
      const largo = b.readUInt16LE(i + 28)
      nombres.push(b.subarray(i + 46, i + 46 + largo).toString('utf8'))
    }
    expect(nombres.at(-1)).toBe('[Content_Types].xml')
  })

  it('la lee la librería actual sin errores', async () => {
    const d = procesarPlanilla((await leerHojas(bytes(ruta))).hojas)
    expect(d.errores).toEqual([])
    expect(d.movimientos).toHaveLength(9)
    expect(d.catalogo.map((c) => c.ticker)).toEqual(['AAPL', 'MSFT', 'KO', 'SPY', 'MELI'])
    expect(d.movimientos[0]).toMatchObject({ fecha: '2025-03-10', operacion: 'Compra', ticker: 'AAPL', cantidad: 20 })
    expect(d.movimientos[7]).toMatchObject({ operacion: 'Dividendo', montoUSD: 4.2 })
  })
})
