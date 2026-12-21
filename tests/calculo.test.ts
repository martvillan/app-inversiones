import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { instantaneas, fechasDeCierre } from '../src/calculo/cierres'
import { ordenar, recorrer, resultadoPapel, resultadoSPY, type Fuentes, type Mov } from '../src/calculo/historia'
import { cambiosDeRatio, ratioEn } from '../src/calculo/ratios'
import { cierresAnuales, dividendos12Meses, resultadoPeriodo, todos, totalesCartera } from '../src/calculo/periodos'

const mov = (fila: number, fecha: string, operacion: Mov['operacion'], ticker: string, cantidad: number, montoARS = 0, comisionARS = 0, ccl = 1000, montoUSD = 0): Mov => ({
  fila, fecha, operacion, ticker, cantidad, montoARS, comisionARS, ccl, montoUSD,
})

describe('cálculos con números a mano', () => {
  // AAA: ratio 10. SPY a 100 todo el tiempo salvo que se diga otra cosa.
  const precios: Record<string, number> = { AAA: 50, SPY: 100 }
  const f: Fuentes = { precio: (t) => precios[t] ?? null, dividendosSPY: [['2025-03-01', 2]], ratio: () => 10 }
  const movs = ordenar([
    mov(1, '2025-01-10', 'Compra', 'AAA', 100, 400_000, 4_000, 1000), // 404 USD; 4 SPY eq.
    mov(2, '2025-02-10', 'Compra', 'AAA', 100, 600_000, 6_000, 1200), // 505 USD; 5 SPY eq.
    mov(3, '2025-04-01', 'Venta', 'AAA', 50, 300_000, 3_000, 1500), // neto 198 USD
    mov(4, '2025-05-01', 'Dividendo', 'AAA', 0, 0, 0, 0, 3.5),
  ])

  it('costo promedio, venta, dividendos y SPY', () => {
    const r = recorrer(movs, '2025-06-30', f)
    const p = r.posiciones.get('AAA')!
    expect(p.invertido).toBeCloseTo(909)
    const costoVendido = 909 * 0.25
    expect(p.realizado).toBeCloseTo(198 - costoVendido)
    expect(p.costo).toBeCloseTo(909 - costoVendido)
    expect(p.cantidad).toBe(150)
    expect(p.valor).toBeCloseTo((150 * 50) / 10)
    expect(p.dividendos).toBe(3.5)
    // SPY: 9 equivalentes; dividendo de 2 por SPY eq. el 1/3; se vende 1/4 al 99%.
    expect(p.spyDividendos).toBeCloseTo(18)
    expect(p.spyU).toBeCloseTo(6.75)
    expect(p.spyRealizado).toBeCloseTo(2.25 * 100 * 0.99 - costoVendido)
    expect(resultadoPapel(p, true)).toBeCloseTo(750 - (909 - costoVendido) + 3.5)
    expect(resultadoSPY(p, false)).toBeCloseTo(675 - (909 - costoVendido))
    const t = totalesCartera(r, false)
    expect(t.resultado).toBeCloseTo(p.resultado! + p.realizado)
    expect(t.porcentaje).toBeCloseTo(t.resultado! / 909)
  })

  it('sin precio: Sin datos', () => {
    const r = recorrer(movs, '2025-06-30', { ...f, precio: (t) => (t === 'AAA' ? null : 100) })
    expect(r.posiciones.get('AAA')!.valor).toBeNull()
    expect(totalesCartera(r, false).resultado).toBeNull()
  })

  it('cambio de ratio: ratio anterior = actual × antes ÷ después, y 0 SPY', () => {
    const m = ordenar([mov(1, '2025-01-10', 'Compra', 'G', 70, 70_000, 0), mov(2, '2025-05-20', 'Compra', 'G', 70)])
    const c = cambiosDeRatio(m)
    expect(ratioEn(58, c, '2025-05-19')).toBe(29)
    expect(ratioEn(58, c, '2025-05-20')).toBe(58)
    const r = recorrer(m, '2025-04-30', { precio: () => 100, dividendosSPY: [], ratio: () => 58 })
    expect(r.posiciones.get('G')!.ratio).toBe(29)
    expect(r.posiciones.get('G')!.valor).toBeCloseTo((70 * 100) / 29)
    const r2 = recorrer(m, '2025-06-30', { precio: () => 100, dividendosSPY: [], ratio: () => 58 })
    expect(r2.posiciones.get('G')!.spyU).toBeCloseTo(0.7)
    expect(r2.posiciones.get('G')!.valor).toBeCloseTo((140 * 100) / 58)
  })

  it('períodos y cierres', () => {
    expect(fechasDeCierre('2025-01-10', '2025-03-15')).toEqual(['2025-01-31', '2025-02-28', '2025-03-15'])
    const s = instantaneas(movs, '2025-06-30', f)
    const total = resultadoPeriodo(null, s[s.length - 1], todos, false, false)!
    const porMes = s.reduce((acc, x, i) => acc + resultadoPeriodo(i ? s[i - 1] : null, x, todos, false, false)!.resultado, 0)
    expect(porMes).toBeCloseTo(total.resultado)
    expect(cierresAnuales(s, '2025-06-30').map((x) => x.fecha)).toEqual(['2025-06-30'])
    expect(dividendos12Meses(movs, 'AAA', '2026-05-01')).toBe(0)
    expect(dividendos12Meses(movs, 'AAA', '2026-04-30')).toBe(3.5)
  })

  it('una venta mayor que la tenencia queda advertida', () => {
    const r = recorrer(ordenar([mov(1, '2025-01-10', 'Compra', 'AAA', 10, 1000), mov(2, '2025-02-10', 'Venta', 'AAA', 20, 3000)]), '2025-03-01', f)
    expect(r.advertencias[0]).toContain('supera la tenencia')
    expect(r.posiciones.get('AAA')!.cantidad).toBe(0)
  })
})

describe('contra el prototipo (datos inventados)', () => {
  // Se ejecuta el cálculo del prototipo tal cual y se compara.
  const html = readFileSync('docs/prototipo.html', 'utf8')
  const desde = html.indexOf('/* ================= Datos inventados')
  const hasta = html.indexOf('const SNAP')
  const fin = html.indexOf('\n', hasta)
  const codigo = html.slice(desde, fin)
  const P = new Function(`${codigo}; return { CAT, MOV, SPYDIV, at, NOW, SNAP, HOY };`)() as {
    CAT: Record<string, [string, string, string, number]>
    MOV: { date: string; op: string; t: string; q?: number; ars?: number; com?: number; ccl: number; usd?: number }[]
    SPYDIV: [string, number][]
    at: (t: string, d: string) => number
    NOW: { P: Record<string, Record<string, number>>; sales: { res: number }[] }
    SNAP: { d: string; P: Record<string, Record<string, number>> }[]
    HOY: string
  }
  const movs: Mov[] = ordenar(
    P.MOV.map((m, i) =>
      m.op === 'D'
        ? mov(i, m.date, 'Dividendo', m.t, 0, 0, 0, 0, m.usd)
        : mov(i, m.date, m.op === 'V' ? 'Venta' : 'Compra', m.t, m.q!, m.ars, m.com, m.ccl),
    ),
  )
  const f: Fuentes = { precio: (t, d) => P.at(t, d), dividendosSPY: P.SPYDIV, ratio: (t) => P.CAT[t][3] }

  it('hoy: cada papel igual que el prototipo', () => {
    const r = recorrer(movs, P.HOY, f)
    expect(r.posiciones.size).toBe(Object.keys(P.NOW.P).length)
    for (const [t, q] of Object.entries(P.NOW.P)) {
      const p = r.posiciones.get(t)!
      expect(p.cantidad, t).toBeCloseTo(q.q, 6)
      expect(p.costo, t).toBeCloseTo(q.cost, 6)
      expect(p.realizado, t).toBeCloseTo(q.real, 6)
      expect(p.dividendos, t).toBeCloseTo(q.div, 6)
      expect(p.valor!, t).toBeCloseTo(q.val, 6)
      expect(p.spyValor!, t).toBeCloseTo(q.spyVal, 6)
      expect(p.spyRealizado!, t).toBeCloseTo(q.spyReal, 6)
      expect(p.spyDividendos!, t).toBeCloseTo(q.spyDiv, 6)
      expect(p.compras, t).toBeCloseTo(q.buyF, 6)
      expect(p.ventas, t).toBeCloseTo(q.sellF, 6)
      expect(p.spyVentas!, t).toBeCloseTo(q.spySellF, 6)
    }
    expect(r.ventas.length).toBe(P.NOW.sales.length)
  })

  it('cierres de mes: los mismos valores', () => {
    const s = instantaneas(movs, P.HOY, f)
    expect(s.map((x) => x.fecha)).toEqual(P.SNAP.map((x) => x.d))
    s.forEach((x, i) => {
      for (const [t, q] of Object.entries(P.SNAP[i].P)) {
        expect(x.posiciones.get(t)!.valor!, `${x.fecha} ${t}`).toBeCloseTo(q.val, 6)
        expect(x.posiciones.get(t)!.spyValor!, `${x.fecha} ${t}`).toBeCloseTo(q.spyVal, 6)
      }
    })
  })
})
