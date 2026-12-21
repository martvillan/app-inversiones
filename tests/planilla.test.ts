import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { horasDeDate, letraColumna, parsearFecha, parsearNumero, parsearRatio, procesarPlanilla, type Hoja } from '../src/planilla'
import { controlMovimientos, movimientosValidos } from '../src/modelo'
import { RELLENO, rellenoEfectivo, tickersAPedir } from '../src/relleno'
import { planillaDe, TITULOS_CAT, TITULOS_MOV, type Valor } from './generar'
import { recorrer, type Fuentes, type Mov } from '../src/calculo/historia'
import { cambiosDeRatio, esCambioDeRatio, ratioEn } from '../src/calculo/ratios'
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

describe('parsearRatio', () => {
  it('texto "700:1" → 700', () => {
    expect(parsearRatio('700:1')).toBe(700)
    expect(parsearRatio(' 20 : 1 ')).toBe(20)
    expect(parsearRatio('1.440:1')).toBe(1440)
    expect(parsearRatio('700:1:00')).toBe(700)
  })
  it('duración guardada por Google Sheets (700:01:00) → 700', () => {
    expect(parsearRatio(new Date(Date.UTC(1900, 0, 29, 4, 1)))).toBe(700)
    // 1.440 horas = 60 días: cruza el 29/02/1900 inexistente de Excel.
    expect(horasDeDate(new Date(Date.UTC(1900, 1, 28, 0, 1)))).toBeCloseTo(1440 + 1 / 60)
    expect(parsearRatio(new Date(Date.UTC(1900, 1, 28, 0, 1)))).toBe(1440)
  })
  it('hora (20:01) → 20', () => {
    expect(parsearRatio(new Date(Date.UTC(1899, 11, 31, 20, 1)))).toBe(20)
  })
  it('número solo', () => {
    expect(parsearRatio(30)).toBe(30)
    expect(parsearRatio('30')).toBe(30)
    expect(parsearRatio('abc:1')).toBeNull()
  })
})

const enc = (t: string[]) => t
const MOV = ['Fecha', 'CCL', 'Ticker', 'Precio', 'Cantidad', 'Comision', 'Operación', 'Dividendo USD']
const CAT = ['Ticker', 'Name', 'Ratio', 'Industry', 'Location']
const cat: Hoja = [enc(CAT), ['KO', 'Coca-Cola', '5:1', 'Consumo', 'EE.UU.'], ['AAPL', 'Apple', '20:1', 'Tecnología', 'EE.UU.']]

describe('formato real de la planilla', () => {
  it('reconoce las hojas por los títulos de la fila 1, con cualquier nombre, orden y columnas extra', () => {
    const hojas = new Map<string, Hoja>([
      ['Resumen', [['Total', 'Ticker', 'Algo']]],
      ['Tickers', [['Location', 'Industry', 'Extra', 'RATIO', 'name', 'ticker'], ['EE.UU.', 'Consumo', 'x', '5:1', 'Coca-Cola', 'KO']]],
      [
        'Hoja 1',
        [
          ['Notas', 'operacion', 'Dividendo usd', 'Comisión', 'cantidad', 'precio', 'ticker', 'ccl', 'FECHA'],
          ['hola', 'Compra', null, 20.5, 10, 410, 'KO', 1200, '05/03/2026'],
        ],
      ],
    ])
    const d = procesarPlanilla(hojas)
    expect(d.errores).toEqual([])
    expect(d.catalogo[0]).toMatchObject({ ticker: 'KO', empresa: 'Coca-Cola', sector: 'Consumo', pais: 'EE.UU.', ratio: 5 })
    expect(d.movimientos).toHaveLength(1)
    expect(d.movimientos[0]).toMatchObject({ fecha: '2026-03-05', operacion: 'Compra', ticker: 'KO', cantidad: 10, precio: 410, montoARS: 4100, comisionARS: 20.5, ccl: 1200 })
  })

  it('ignora las filas arrastradas con "Compra" y fórmulas, sin Ticker o sin Cantidad', () => {
    const hojas = new Map<string, Hoja>([
      ['Catálogo', cat],
      [
        'Movimientos',
        [
          enc(MOV),
          ['05/03/2026', 1200, 'KO', 400, 10, 20, 'Compra', null],
          [null, null, null, null, null, 0, 'Compra', null], // fila arrastrada
          [null, null, null, null, null, 0, 'Compra', null],
          ['06/03/2026', 1200, 'KO', 400, null, 0, 'Compra', null], // sin cantidad
          ['07/03/2026', null, 'KO', null, null, 0, 'Dividendo', null], // dividendo sin monto
          [null, null, null, null, null, null, null, null],
        ],
      ],
    ])
    const d = procesarPlanilla(hojas)
    expect(d.errores).toEqual([])
    expect(d.movimientos.map((m) => m.fila)).toEqual([2])
  })

  it('números con "$", puntos de miles y coma decimal; fechas como texto', () => {
    const hojas = new Map<string, Hoja>([
      ['Catálogo', cat],
      ['Movimientos', [enc(MOV), ['5/3/26', '1.250,5', 'ko', '$ 1.234,56', '2', '$12,35', 'compra', null], ['31/12/2025', null, 'KO', null, null, null, 'Dividendo', 'US$ 1,5']]],
    ])
    const d = procesarPlanilla(hojas)
    expect(d.errores).toEqual([])
    expect(d.movimientos[0]).toMatchObject({ fecha: '2026-03-05', ticker: 'KO', precio: 1234.56, cantidad: 2, montoARS: 2469.12, comisionARS: 12.35, ccl: 1250.5 })
    expect(d.movimientos[1]).toMatchObject({ fecha: '2025-12-31', operacion: 'Dividendo', montoUSD: 1.5 })
    expect(parsearNumero('-$ 1.000')).toBe(-1000)
  })

  it('Compra con Precio 0 es un cambio de ratio: el CCL puede faltar', () => {
    const hojas = new Map<string, Hoja>([
      ['Catálogo', cat],
      ['Movimientos', [enc(MOV), ['01/06/2026', null, 'KO', 0, 15, 0, 'Compra', null], ['02/06/2026', null, 'KO', 0, 15, 100, 'Compra', null]]],
    ])
    const d = procesarPlanilla(hojas)
    expect(d.movimientos[0]).toMatchObject({ precio: 0, montoARS: 0, cantidad: 15, conError: false })
    // Con comisión hace falta el CCL para pasarla a dólares.
    expect(d.errores.map((e) => `${e.fila}|${e.columna}|${e.mensaje}`)).toEqual(['3|B (CCL)|Obligatorio.'])
    const movs = movimientosValidos(d)
    expect(movs).toHaveLength(1)
    expect(esCambioDeRatio(movs[0])).toBe(true)
  })

  it('reporta los errores con el nombre real de la hoja y el título real de la columna', () => {
    const hojas = new Map<string, Hoja>([
      ['Tickers', [enc(CAT), ['KO', 'Coca-Cola', 'abc:1', 'Consumo', 'EE.UU.'], ['KO', 'Otra', 0, '', '']]],
      [
        'Hoja 1',
        [
          ['Fecha', 'CCL', 'Ticker', 'Precio', 'Cantidad', 'Comisión', 'Operación', 'Dividendo USD'],
          ['31/02/2026', 1200, 'KO', 400, 10, 0, 'Compra', null],
          ['05/03/2026', 0, 'KO', 0, 10, 0, 'Venta', null],
          ['05/03/2026', 1200, 'TSLA', 400, 10, 0, 'Transferencia', null],
          ['05/03/2026', 1200, 'KO', 400, 10, 0, null, null],
          ['05/03/2026', null, 'KO', null, null, null, 'Dividendo', 'abc'],
        ],
      ],
    ])
    const e = procesarPlanilla(hojas).errores.map((x) => `${x.hoja}|${x.fila}|${x.columna}|${x.mensaje}`)
    expect(e).toEqual([
      'Hoja 1|2|A (Fecha)|Fecha inválida: "31/02/2026" (usar día/mes/año).',
      'Hoja 1|3|D (Precio)|Debe ser mayor que 0 (vale 0).',
      'Hoja 1|3|B (CCL)|Debe ser mayor que 0 (vale 0).',
      'Hoja 1|4|C (Ticker)|TSLA no está en el Catálogo.',
      'Hoja 1|4|G (Operación)|"Transferencia" no es Compra, Venta ni Dividendo.',
      'Hoja 1|5|G (Operación)|Obligatoria (Compra, Venta o Dividendo).',
      'Hoja 1|6|H (Dividendo USD)|No es un número: "abc".',
      'Tickers|2|C (Ratio)|Ratio no válido: "abc:1" (usar, por ejemplo, 700:1).',
      'Tickers|3|A (Ticker)|Ticker repetido: KO ya está en la fila 2.',
      'Tickers|3|C (Ratio)|Ratio debe ser mayor que 0 (vale 0).',
    ])
  })

  it('avisa si faltan hojas o columnas, con el nombre real de la hoja', () => {
    const d = procesarPlanilla(new Map<string, Hoja>([['Hoja 1', [['Fecha', 'Ticker', 'Cantidad', 'Precio']]]]))
    const msj = d.errores.map((e) => `${e.hoja}|${e.mensaje}`)
    expect(msj.some((m) => m.startsWith('Hoja 1|Faltan columnas en la fila de títulos: CCL, Comision, Operación, Dividendo USD'))).toBe(true)
    expect(msj.some((m) => /No se encontró la hoja de catálogo/.test(m))).toBe(true)
  })
})

it('leída del .xlsx: Comision por fórmula y Ratio guardado como duración', async () => {
  const xlsx = planillaDe(
    [
      TITULOS_MOV,
      [{ fecha: '2026-03-05' }, 1200, 'KO', 400, 10, { f: 'ROUND(D2*E2*0.005,2)', v: 20 }, 'Compra', ''],
      ['', '', '', '', '', { f: 'ROUND(D3*E3*0.005,2)', v: 0 }, 'Compra', ''],
    ],
    [TITULOS_CAT, ['KO', 'Coca-Cola', { horas: 700 + 1 / 60 }, 'Consumo', 'EE.UU.'], ['MELI', 'MercadoLibre', { horas: 1440 + 1 / 60 }, 'Comercio', 'Argentina']],
  )
  const d = procesarPlanilla((await leerHojas(xlsx)).hojas)
  expect(d.errores).toEqual([])
  expect(d.catalogo.map((c) => c.ratio)).toEqual([700, 1440])
  expect(d.movimientos).toHaveLength(1)
  expect(d.movimientos[0]).toMatchObject({ fecha: '2026-03-05', comisionARS: 20, montoARS: 4000 })
})

describe('fila de títulos dentro de las primeras 10 filas', () => {
  const arriba: Hoja = [
    ['Mis inversiones', null, 'Ticker'], // una celda "Ticker" suelta no alcanza
    [null, 'Actualizado a mano', null, null, 'Notas'],
  ]
  const datos: Hoja = [
    ['05/03/2026', 1200, 'KO', 400, 10, 20, 'Compra', null],
    [null, null, null, null, null, 0, 'Compra', null], // arrastrada
    ['31/02/2026', 1200, 'KO', 400, 10, 0, 'Compra', null], // fila 6: fecha inválida
  ]

  it('títulos en la fila 3 con algo escrito en las filas 1 y 2: se ignora lo de arriba y las filas son las reales', () => {
    const d = procesarPlanilla(new Map<string, Hoja>([['Catálogo', cat], ['Hoja 1', [...arriba, enc(MOV), ...datos]]]))
    expect(d.movimientos.map((m) => m.fila)).toEqual([4, 6])
    expect(d.movimientos[0]).toMatchObject({ fecha: '2026-03-05', ticker: 'KO', cantidad: 10, conError: false })
    expect(d.errores.map((e) => `${e.hoja}|${e.fila}|${e.columna}`)).toEqual(['Hoja 1|6|A (Fecha)'])
  })

  it('faltan columnas: el error dice la fila real de los títulos', () => {
    const d = procesarPlanilla(new Map<string, Hoja>([['Catálogo', cat], ['Hoja 1', [...arriba, ['Fecha', 'Ticker', 'Cantidad', 'Precio']]]]))
    expect(d.errores.map((e) => `${e.hoja}|${e.fila}|${e.mensaje}`)).toEqual(['Hoja 1|3|Faltan columnas en la fila de títulos: CCL, Comision, Operación, Dividendo USD.'])
  })

  it('títulos en la fila 11: no se encuentran', () => {
    const vacias: Hoja = Array.from({ length: 10 }, () => [null])
    const d = procesarPlanilla(new Map<string, Hoja>([['Catálogo', cat], ['Hoja 1', [...vacias, enc(MOV), ...datos]]]))
    expect(d.errores.map((e) => e.mensaje)).toEqual([
      'No se encontró la hoja de movimientos: ninguna hoja tiene, en sus primeras 10 filas, los títulos Fecha, CCL, Ticker, Precio, Cantidad, Comision, Operación, Dividendo USD.',
    ])
  })

  it('leída de un .xlsx: títulos en la fila 3, con texto arriba o con las filas 1 y 2 sin celdas', async () => {
    for (const encima of [arriba, [[], []]] as Valor[][][]) {
      const xlsx = planillaDe([...encima, TITULOS_MOV, ...(datos as Valor[][])], [TITULOS_CAT, ['KO', 'Coca-Cola', '5:1', 'Consumo', 'EE.UU.']])
      const d = procesarPlanilla((await leerHojas(xlsx)).hojas)
      expect(d.movimientos.map((m) => m.fila)).toEqual([4, 6])
      expect(d.errores.map((e) => `${e.hoja}|${e.fila}|${e.columna}`)).toEqual(['Hoja 1|6|A (Fecha)'])
    }
  })
})

describe('el orden de las filas no importa', () => {
  const filas: Hoja = [
    ['10/01/2025', 1000, 'AAPL', 1000, 100, 50, 'Compra', null],
    ['10/02/2025', 1100, 'AAPL', 1200, 50, 30, 'Compra', null],
    ['01/03/2025', null, 'KO', null, null, null, 'Dividendo', 1.2],
    ['15/03/2025', 1200, 'KO', 800, 20, 10, 'Compra', null],
    ['01/04/2025', null, 'AAPL', 0, 150, 0, 'Compra', null], // cambio de ratio 20 → 10
    ['10/05/2025', 1300, 'AAPL', 700, 200, 40, 'Venta', null],
    ['01/06/2025', null, 'KO', null, null, null, 'Dividendo', 0.8],
  ]
  const leer = (orden: number[]) => {
    const hojas = new Map<string, Hoja>([
      ['Tickers', [enc(CAT), ['KO', 'Coca-Cola', '5:1', 'Consumo', 'EE.UU.'], ['AAPL', 'Apple', '10:1', 'Tecnología', 'EE.UU.']]],
      ['Hoja 1', [enc(MOV), ...orden.map((i) => filas[i])]],
    ])
    const d = procesarPlanilla(hojas)
    expect(d.errores).toEqual([])
    const movs = movimientosValidos(d)
    const f: Fuentes = { precio: () => 100, dividendosSPY: [['2025-04-15', 1]], ratio: (t) => (t === 'AAPL' ? 10 : 5) }
    return { movs, r: recorrer(movs, '2025-12-31', f), cambios: cambiosDeRatio(movs.filter((m) => m.ticker === 'AAPL')) }
  }
  it('venta antes de la compra, cambio de ratio antes de las compras y dividendo viejo al final dan lo mismo', () => {
    const a = leer([0, 1, 2, 3, 4, 5, 6])
    const b = leer([5, 4, 6, 3, 1, 0, 2])
    const sinFila = (m: Mov) => ({ ...m, fila: 0 })
    expect(b.movs.map(sinFila)).toEqual(a.movs.map(sinFila))
    expect(b.movs.map((m) => m.fecha)).toEqual([...b.movs.map((m) => m.fecha)].sort())
    expect(b.r.advertencias).toEqual([])
    expect(a.r.advertencias).toEqual([])
    // Todo igual salvo los números de fila.
    const sinFilas = (x: unknown) => JSON.parse(JSON.stringify(x, (k, v) => (k === 'fila' ? 0 : v)))
    expect(sinFilas([...b.r.posiciones.entries()])).toEqual(sinFilas([...a.r.posiciones.entries()]))
    expect(b.r.ventas.map((v) => ({ ...v, fila: 0 }))).toEqual(a.r.ventas.map((v) => ({ ...v, fila: 0 })))
    expect(b.cambios.map((c) => ({ ...c, fila: 0 }))).toEqual(a.cambios.map((c) => ({ ...c, fila: 0 })))
    expect(ratioEn(10, b.cambios, '2025-03-31')).toBe(5)
    const aapl = b.r.posiciones.get('AAPL')!
    expect(aapl.cantidad).toBe(100)
    expect(b.r.posiciones.get('KO')!.dividendos).toBeCloseTo(2)
  })
})

describe('planillas de ejemplo', () => {
  it('cartera-ejemplo.xlsx se lee sin errores (fórmulas, duraciones, fechas como texto, filas arrastradas)', async () => {
    const d = procesarPlanilla((await leerHojas(bytes('ejemplo/cartera-ejemplo.xlsx'))).hojas)
    expect(d.errores).toEqual([])
    expect(d.catalogo.map((c) => [c.ticker, c.ratio])).toEqual([
      ['AAPL', 20],
      ['KO', 5],
      ['MSFT', 30],
      ['VIST', 3],
      ['BRK.B', 22],
    ])
    expect(d.movimientos).toHaveLength(8)
    expect(d.movimientos[0]).toMatchObject({ fecha: '2026-01-05', operacion: 'Compra', ticker: 'AAPL', cantidad: 40, precio: 30864.2, comisionARS: 6172.84, ccl: 1210.5 })
    expect(d.movimientos[0].montoARS).toBeCloseTo(1234568)
    expect(d.movimientos[1]).toMatchObject({ fecha: '2026-02-28', comisionARS: 2050 })
    expect(d.movimientos[3]).toMatchObject({ operacion: 'Dividendo', montoUSD: 1.23 })
    expect(d.movimientos[4]).toMatchObject({ ticker: 'MSFT', precio: 0, montoARS: 0, ccl: null, conError: false })
    expect(d.movimientos[5]).toMatchObject({ ticker: 'VIST', precio: 12345.67, ccl: 1250.5 })
    expect(d.movimientos[7]).toMatchObject({ fecha: '2026-04-01', operacion: 'Dividendo', montoUSD: 0.9 })
    const movs = movimientosValidos(d)
    expect(movs).toHaveLength(8)
    expect(movs.map((m) => m.fecha)).toEqual([...movs.map((m) => m.fecha)].sort())
  })

  it('cartera-ejemplo-con-errores.xlsx reporta cada error con hoja, fila y columna', async () => {
    const d = procesarPlanilla((await leerHojas(bytes('ejemplo/cartera-ejemplo-con-errores.xlsx'))).hojas)
    const e = d.errores.map((x) => `${x.hoja}|${x.fila}|${x.columna}`)
    expect(e).toEqual([
      'Hoja 1|12|A (Fecha)',
      'Hoja 1|13|C (Ticker)',
      'Hoja 1|14|D (Precio)',
      'Hoja 1|14|B (CCL)',
      'Hoja 1|15|H (Dividendo USD)',
      'Hoja 1|16|D (Precio)',
      'Hoja 1|16|F (Comision)', // la fórmula da negativa con Precio negativo
      'Hoja 1|17|G (Operación)',
      'Hoja 1|18|G (Operación)',
      'Tickers|7|A (Ticker)',
      'Tickers|8|B (Ratio)',
      'Tickers|9|B (Ratio)',
    ])
    expect(d.movimientos.find((m) => m.fila === 19)).toMatchObject({ fecha: '2026-08-05', operacion: 'Compra', ticker: 'KO', precio: 1234.56, ccl: 1250.5, conError: false })
    expect(d.catalogo).toHaveLength(8)
  })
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
})

describe('control de movimientos', () => {
  it('cada fila con su estado y motivo, sin montos; las vacías agrupadas por rango', () => {
    const hojas = new Map<string, Hoja>([
      ['Tickers', [enc(CAT), ['KO', 'Coca-Cola', '5:1', 'Consumo', 'EE.UU.'], ['ZZZ', 'Mal', 'abc:1', '', ''], ['AAPL', 'Apple', '20:1', '', '']]],
      [
        'Hoja 1',
        [
          ['Mis inversiones'],
          [],
          enc(MOV),
          ['05/03/2026', 1200, 'KO', 400, 10, 4, 'Compra', null], // 4 usada
          ['05/03/2026', 1200, 'KO', 400, null, 0, 'Compra', null], // 5 sin Cantidad
          ['31/02/2026', 1200, 'KO', 400, 2, 0, 'Compra', null], // 6 error en Fecha
          ['05/03/2026', 1200, 'ZZZ', 400, 3, 0, 'Compra', null], // 7 papel con error en el Catálogo
          ['05/03/2026', null, 'KO', null, null, null, 'Dividendo', null], // 8 dividendo sin monto
          ['05/03/2026', null, 'KO', null, null, null, 'Dividendo', 1.5], // 9 dividendo usado
          [null, null, null, null, null, 0, 'Compra', null], // 10–12 arrastradas
          [null, null, null, null, null, 0, 'Compra', null],
          [null, null, null, null, null, 0, 'Compra', null],
          ['05/03/2026', 1200, null, 400, 5, 0, 'Compra', null], // 13 sin Ticker
          [null, null, null, null, null, 0, 'Compra', null], // 14
        ],
      ],
    ])
    const d = procesarPlanilla(hojas)
    const c = controlMovimientos(d).map((x) => `${x.fila}${x.hasta > x.fila ? `-${x.hasta}` : ''}|${x.ticker}|${x.cantidad ?? '—'}|${x.estado}|${x.motivo}`)
    expect(c).toEqual([
      '4|KO|10|usada|',
      '5|KO|—|descartada|sin Cantidad',
      '6|KO|2|descartada|error en Fecha',
      '7|ZZZ|3|descartada|el papel tiene un error en el Catálogo',
      '8|KO|—|descartada|Dividendo sin Dividendo USD',
      '9|KO|—|usada|',
      '10-12||—|ignorada|sin Ticker ni Cantidad',
      '13||5|descartada|sin Ticker',
      '14||—|ignorada|sin Ticker ni Cantidad',
    ])
    // Sin montos: ni Precio, ni Comision, ni CCL, ni Dividendo USD.
    expect(JSON.stringify(controlMovimientos(d))).not.toMatch(/400|1200|1\.5/)
  })
})

describe('títulos repetidos', () => {
  it('un título esperado dos veces es un error que dice cuáles columnas; la hoja no se lee', () => {
    const d = procesarPlanilla(
      new Map<string, Hoja>([
        ['Catálogo', cat],
        ['Hoja 1', [['Fecha', 'CCL', 'Ticker', 'Precio', 'Cantidad', 'Comision', 'Operación', 'Dividendo USD', 'ticker', 'Notas', 'Notas'], ['05/03/2026', 1200, 'KO', 400, 10, 0, 'Compra', null, 'KO']]],
      ]),
    )
    expect(d.errores.map((e) => `${e.hoja}|${e.fila}|${e.mensaje}`)).toEqual(['Hoja 1|1|Columnas repetidas: Ticker (C y I). Dejá una sola de cada una; la hoja no se lee.'])
    expect(d.movimientos).toEqual([])
  })
})

describe('hoja Relleno', () => {
  const base = (relleno?: Hoja) =>
    new Map<string, Hoja>([['Catálogo', cat], ['Hoja 1', [enc(MOV), ['05/03/2026', 1200, 'KO', 400, 10, 0, 'Compra', null]]], ...(relleno ? [['Otra', relleno] as [string, Hoja]] : [])])

  it('lee los tickers de la columna «Relleno» (títulos en cualquiera de las primeras 10 filas)', () => {
    const d = procesarPlanilla(base([['Lista para disimular'], [null, 'relleno'], [null, 'pep'], [null, 'NVDA'], [null, null], [null, 'PEP'], [null, 'no vale!']]))
    expect(d.relleno).toEqual(['PEP', 'NVDA'])
    expect(d.errores.map((e) => `${e.hoja}|${e.fila}|${e.columna}`)).toEqual(['Otra|7|B (relleno)'])
  })

  it('sin hoja: null; con la hoja vacía: lista vacía (se usa la fija)', () => {
    expect(procesarPlanilla(base()).relleno).toBeNull()
    expect(procesarPlanilla(base([['Relleno']])).relleno).toEqual([])
    expect(rellenoEfectivo(['KO'], []).origen).toBe('fija')
    expect(rellenoEfectivo(['KO'], null).tickers).toEqual(RELLENO.filter((t) => t !== 'KO'))
  })

  it('los que coinciden con papeles de Movimientos (y SPY) no cuentan como relleno', () => {
    const r = rellenoEfectivo(['KO', 'AAPL'], ['KO', 'PEP', 'SPY', 'NVDA', 'aapl'])
    expect(r).toEqual({ tickers: ['PEP', 'NVDA'], origen: 'hoja' })
    expect(tickersAPedir(['KO', 'AAPL'], r.tickers)).toEqual(['KO', 'AAPL', 'SPY', 'PEP', 'NVDA'])
  })
})
