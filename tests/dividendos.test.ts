// Dividendos por año: detalle de cada papel y tabla de la pestaña
// Dividendos, que coinciden entre sí y con los movimientos. Datos inventados.
import { describe, expect, it } from 'vitest'
import { instantaneas } from '../src/calculo/cierres'
import { dividendosEInvertido, dividendosPorAnio, ordenarPapeles, papelQueMasCobro, rendimiento12Meses, tablaDividendos } from '../src/calculo/dividendos'
import { ordenar, recorrer, type Fuentes, type Mov } from '../src/calculo/historia'

const HOY = '2026-08-15'
let fila = 0
const compra = (fecha: string, ticker: string, cantidad: number, usd: number): Mov => ({ fila: ++fila, fecha, operacion: 'Compra', ticker, cantidad, montoARS: usd * 1000, comisionARS: 0, ccl: 1000, montoUSD: 0 })
const venta = (fecha: string, ticker: string, cantidad: number, usd: number): Mov => ({ ...compra(fecha, ticker, cantidad, usd), operacion: 'Venta' })
const div = (fecha: string, ticker: string, usd: number): Mov => ({ fila: ++fila, fecha, operacion: 'Dividendo', ticker, cantidad: 0, montoARS: 0, comisionARS: 0, ccl: 0, montoUSD: usd })

const MOVS = ordenar([
  compra('2024-02-01', 'KO', 10, 500),
  div('2024-04-01', 'KO', 4),
  div('2024-10-01', 'KO', 6),
  compra('2025-03-01', 'KO', 10, 700), // costo al 31/12/2025: 1200
  div('2025-04-01', 'KO', 12),
  div('2026-04-01', 'KO', 15), // en curso: costo actual 1200
  compra('2024-05-01', 'XOM', 5, 400),
  div('2024-09-01', 'XOM', 8),
  div('2025-02-01', 'XOM', 9),
  venta('2025-06-01', 'XOM', 5, 450), // vendido: sin costo al 31/12/2025
  compra('2025-01-10', 'T', 2, 100),
  div('2026-01-10', 'T', 1.5),
])
const f: Fuentes = { precio: () => 50, dividendosSPY: [], ratio: () => 1 }
const e = { hoy: HOY, movs: MOVS, cierres: instantaneas(MOVS, HOY, f), ahora: recorrer(MOVS, HOY, f) }

describe('dividendos por año', () => {
  it('detalle: total por año (los más recientes primero) y rendimiento sobre el costo al cierre del año', () => {
    expect(dividendosPorAnio(e, 'KO')).toEqual([
      { anio: '2026', usd: 15, costo: 1200, rendimiento: 15 / 1200 },
      { anio: '2025', usd: 12, costo: 1200, rendimiento: 12 / 1200 },
      { anio: '2024', usd: 10, costo: 500, rendimiento: 10 / 500 },
    ])
    // Vendido antes del cierre del año: sin rendimiento.
    expect(dividendosPorAnio(e, 'XOM')).toEqual([
      { anio: '2025', usd: 9, costo: null, rendimiento: null },
      { anio: '2024', usd: 8, costo: 400, rendimiento: 8 / 400 },
    ])
    expect(dividendosPorAnio(e, 'MSFT')).toEqual([])
  })
  it('tabla: papeles por total (también vendidos), años del más reciente al más viejo, totales por año', () => {
    const t = tablaDividendos(MOVS)
    expect(t.anios).toEqual(['2026', '2025', '2024'])
    expect(t.filas.map((x) => [x.ticker, x.total])).toEqual([['KO', 37], ['XOM', 17], ['T', 1.5]])
    expect([...t.totales]).toEqual([['2026', 16.5], ['2025', 21], ['2024', 18]])
    expect(t.total).toBe(55.5)
  })
  it('detalle, tabla y movimientos coinciden', () => {
    const t = tablaDividendos(MOVS)
    for (const fila of t.filas) {
      const detalle = dividendosPorAnio(e, fila.ticker)
      for (const d of detalle) expect(fila.porAnio.get(d.anio)).toBe(d.usd)
      expect(detalle.reduce((a, d) => a + d.usd, 0)).toBeCloseTo(fila.total, 9)
      // Con los movimientos: la suma de los dividendos del papel, y el total cobrado del recorrido.
      expect(MOVS.filter((m) => m.ticker === fila.ticker && m.operacion === 'Dividendo').reduce((a, m) => a + m.montoUSD, 0)).toBeCloseTo(fila.total, 9)
      expect(e.ahora.posiciones.get(fila.ticker)!.dividendos).toBeCloseTo(fila.total, 9)
    }
    for (const y of t.anios) expect(t.totales.get(y)).toBeCloseTo(MOVS.filter((m) => m.operacion === 'Dividendo' && m.fecha.startsWith(y)).reduce((a, m) => a + m.montoUSD, 0), 9)
  })
})

describe('gráficos «Total por año» y «Por papel y año»', () => {
  const ratio = (fecha: string, ticker: string, cantidad: number): Mov => ({ ...compra(fecha, ticker, cantidad, 0), ratio: true })
  const entrada = (movs: Mov[]) => ({ hoy: HOY, movs, cierres: instantaneas(movs, HOY, f), ahora: recorrer(movs, HOY, f) })
  const INV = ordenar([
    // KO: tres compras (una con comisión y otro CCL) y una venta parcial; sin cobros en 2023.
    compra('2021-05-01', 'KO', 10, 100),
    div('2022-04-01', 'KO', 3),
    { ...compra('2022-06-01', 'KO', 10, 0), montoARS: 396_000, comisionARS: 4_000, ccl: 2000 }, // 200
    compra('2024-02-01', 'KO', 20, 300), // 600 por 40
    div('2024-04-01', 'KO', 5),
    div('2024-10-01', 'KO', 6.25),
    venta('2025-03-01', 'KO', 10, 999), // un cuarto: quedan 450
    // XOM: vendido entero en 2025; cobra también después de vender.
    compra('2022-03-01', 'XOM', 5, 400),
    div('2022-09-01', 'XOM', 20),
    venta('2025-06-01', 'XOM', 5, 450),
    div('2025-07-01', 'XOM', 2),
    // T: cambio de ratio (más CEDEARs, sin costo).
    compra('2024-01-10', 'T', 2, 80),
    ratio('2025-05-05', 'T', 6),
    div('2025-08-01', 'T', 1),
    // MSFT: nunca cobró; cuenta en lo invertido del total.
    compra('2025-01-10', 'MSFT', 1, 50),
  ])
  const x = entrada(INV)
  const invertido = (t?: string) => dividendosEInvertido(x, t).map((a) => a.invertido)

  it('años seguidos, desde el primero con dividendos hasta el actual, los mismos para cada papel', () => {
    const anios = ['2022', '2023', '2024', '2025', '2026']
    for (const t of [undefined, 'KO', 'XOM', 'T']) expect(dividendosEInvertido(x, t).map((a) => a.anio)).toEqual(anios)
    expect(dividendosEInvertido(x).map((a) => a.cierre)).toEqual(['2022-12-31', '2023-12-31', '2024-12-31', '2025-12-31', null])
  })
  it('los totales coinciden con la tabla «Por año (u$s)»', () => {
    for (const en of [x, e]) {
      const t = tablaDividendos(en.movs)
      const a = dividendosEInvertido(en)
      for (const c of a) expect(c.usd).toBe(t.totales.get(c.anio) ?? 0)
      expect(a.reduce((s, c) => s + c.usd, 0)).toBeCloseTo(t.total, 9)
      for (const fila of t.filas) {
        const b = dividendosEInvertido(en, fila.ticker)
        for (const c of b) expect(c.usd).toBe(fila.porAnio.get(c.anio) ?? 0)
        expect(b.reduce((s, c) => s + c.usd, 0)).toBeCloseTo(fila.total, 9)
      }
    }
  })
  it('invertido: varias compras y venta parcial, venta total, cambio de ratio y antes de la primera compra', () => {
    const cerca = (r: (number | null)[], esperado: (number | null)[]) => {
      expect(r.length).toBe(esperado.length)
      r.forEach((v, i) => (esperado[i] === null ? expect(v).toBeNull() : expect(v).toBeCloseTo(esperado[i]!, 9)))
    }
    cerca(invertido('KO'), [300, 300, 600, 450, 450])
    cerca(invertido('XOM'), [400, 400, 400, 0, 0])
    cerca(invertido('T'), [null, null, 80, 80, 80])
    cerca(invertido(), [700, 700, 1080, 580, 580]) // la suma, con MSFT desde 2025
  })
  it('rendimiento de cada año: lo cobrado ÷ lo invertido al 31/12; en el actual, ÷ lo invertido hoy', () => {
    const cobra = entrada(ordenar([...INV, div('2026-03-01', 'KO', 11.6)]))
    const r = dividendosEInvertido(cobra).map((a) => a.rendimiento)
    expect(r[0]).toBeCloseTo(23 / 700, 9)
    expect(r[1]).toBeNull() // 2023: sin cobros
    expect(r[2]).toBeCloseTo(11.25 / 1080, 9)
    expect(r[3]).toBeCloseTo(3 / 580, 9) // con el dividendo de XOM, ya vendido
    expect(r[4]).toBeCloseTo(11.6 / 580, 9)
    // Un solo papel: el mismo que «Dividendos por año» de su detalle.
    for (const d of dividendosPorAnio(cobra, 'KO')) expect(dividendosEInvertido(cobra, 'KO').find((a) => a.anio === d.anio)!.rendimiento).toBeCloseTo(d.rendimiento!, 9)
    // Todo vendido: lo invertido es cero.
    expect(dividendosEInvertido(cobra, 'XOM')[3]).toMatchObject({ usd: 2, invertido: 0, rendimiento: null })
  })
  it('rendimiento 12 meses: solo los papeles que hoy se tienen ÷ lo invertido hoy', () => {
    const movs = ordenar([
      compra('2025-01-10', 'KO', 10, 400),
      div('2025-08-10', 'KO', 100), // hace más de 12 meses
      div('2025-10-01', 'KO', 8),
      div('2026-04-01', 'KO', 7),
      compra('2025-01-10', 'MSFT', 1, 100), // no cobró: cuenta en lo invertido
      compra('2025-01-10', 'XOM', 5, 300),
      div('2026-02-01', 'XOM', 50),
      venta('2026-03-01', 'XOM', 5, 310), // vendido: su dividendo no cuenta
    ])
    expect(rendimiento12Meses(entrada(movs))).toBeCloseTo(15 / 500, 9)
    // Sin cobros en 12 meses, o con todo vendido: sin dato.
    expect(rendimiento12Meses(entrada([compra('2025-01-10', 'KO', 1, 100)]))).toBeNull()
    expect(rendimiento12Meses(entrada(movs.filter((m) => m.ticker === 'XOM')))).toBeNull()
  })
  it('el papel al abrir es el que más cobró en total, en dólares', () => {
    expect(papelQueMasCobro(INV)).toBe('XOM') // 22 contra 14,25 de KO
    expect(papelQueMasCobro(MOVS)).toBe('KO')
  })
  it('sin dividendos: sin años y sin papel', () => {
    const solo = entrada([compra('2024-01-10', 'KO', 2, 100)])
    expect(dividendosEInvertido(solo)).toEqual([])
    expect(papelQueMasCobro(solo.movs)).toBeNull()
  })
})

describe('orden de la tabla «Por papel»', () => {
  const f = (ticker: string, total: number | null, meses: number | null, rendimiento: number | null) => ({ ticker, total, meses, rendimiento })
  // B y C empatan en todo (C, con el ruido de sumar decimales); D y E no tienen rendimiento.
  const FILAS = [f('E', 5, 0, null), f('C', 0.1 + 0.2, 0.1 + 0.2, 0.05), f('A', 10.001, 1, 0.0501), f('B', 0.3, 0.3, 0.05), f('D', 10.002, 2, null)]
  const orden = (...a: [Parameters<typeof ordenarPapeles>[1], boolean]) => ordenarPapeles(FILAS, ...a).map((x) => x.ticker).join('')
  it('cada columna en los dos sentidos: valor exacto, empates A-Z y «—» al final', () => {
    expect(orden('papel', false)).toBe('ABCDE')
    expect(orden('papel', true)).toBe('EDCBA')
    expect(orden('total', false)).toBe('DAEBC')
    expect(orden('total', true)).toBe('BCEAD')
    expect(orden('meses', false)).toBe('DABCE')
    expect(orden('meses', true)).toBe('EBCAD')
    expect(orden('rendimiento', false)).toBe('ABCDE') // 5,01% y 5,00% se ven iguales
    expect(orden('rendimiento', true)).toBe('BCADE')
  })
  it('sin dato en total o 12 meses, también al final; no cambia la lista original', () => {
    const filas = [f('X', null, null, null), f('Y', 1, 1, 1)]
    for (const c of ['total', 'meses'] as const) for (const i of [false, true]) expect(ordenarPapeles(filas, c, i).map((x) => x.ticker)).toEqual(['Y', 'X'])
    expect(filas[0].ticker).toBe('X')
  })
})
