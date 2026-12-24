// Dividendos por año: detalle de cada papel y tabla de la pestaña
// Dividendos, que coinciden entre sí y con los movimientos. Datos inventados.
import { describe, expect, it } from 'vitest'
import { instantaneas } from '../src/calculo/cierres'
import { dividendosPorAnio, tablaDividendos } from '../src/calculo/dividendos'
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
