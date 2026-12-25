// Cambios de ratio y splits en EE.UU.: los cálculos históricos se hacen en
// unidades de hoy (CEDEARs de hoy y precios ajustados por splits), así que
// el valor no salta ni con el split ni con la acreditación de los CEDEARs.
import { describe, expect, it } from 'vitest'
import { recorrer } from '../src/calculo/historia'
import { revisarRatios } from '../src/calculo/ratios'
import { conSplits, factorSplitsDesde, sumarResultado, type HistorialTicker } from '../src/fuentes/historial'
import { armarModelo } from '../src/modelo'
import type { DatosPlanilla, ItemCatalogo, Movimiento } from '../src/planilla'
import type { PreciosGuardados } from '../src/precios'

const HOY = '2026-12-21'

const dias = (desde: string, hasta: string) => {
  const r: string[] = []
  for (let t = Date.parse(desde); t <= Date.parse(hasta); t += 864e5) r.push(new Date(t).toISOString().slice(0, 10))
  return r
}

/** Historial de Tiingo: cierre SIN ajustar (antes / desde el split) y el split. */
function historial(ticker: string, antes: number, despues: number, split: [string, number] | null, conocidos = true): HistorialTicker {
  const h: HistorialTicker = {
    ticker,
    rangos: [{ desde: '2025-01-01', hasta: '2026-11-30' }],
    cierres: dias('2025-01-01', '2026-11-30').map((d) => [d, split && d >= split[0] ? despues : antes]),
    dividendos: [],
  }
  if (conocidos) h.splits = split ? [split] : []
  return h
}

let fila = 1
const compra = (fecha: string, ticker: string, cantidad: number, montoARS: number): Movimiento => ({
  fila: fila++, fecha, operacion: 'Compra', ticker, cantidad, precio: montoARS / cantidad, montoARS, comisionARS: 0, ccl: montoARS ? 1000 : null, montoUSD: null, conError: false,
})
const cat = (ticker: string, ratio: number): ItemCatalogo => ({ fila: fila++, ticker, empresa: ticker, sector: 'X', pais: 'United States', ratio, conError: false })

function modelo(movs: Movimiento[], catalogo: ItemCatalogo[], hs: HistorialTicker[], hoy: Record<string, number>) {
  const datos: DatosPlanilla = { movimientos: movs, catalogo: [...catalogo, cat('SPY', 20)], errores: [], control: [], relleno: null }
  const precios = { actualizadoEn: 0, ccl: { valor: 1000 }, porTicker: Object.fromEntries(Object.entries(hoy).map(([t, p]) => [t, { precio: p }])) } as unknown as PreciosGuardados
  const spy = historial('SPY', 500, 500, null)
  return armarModelo({ datos, precios, historial: new Map([...hs, spy].map((h) => [h.ticker, h])), serieCCL: [], hoy: HOY })
}
const valorEn = (m: ReturnType<typeof modelo>, t: string, fecha: string) => recorrer(m.movs, fecha, m.fuentes).posiciones.get(t)!.valor

describe('cambios de ratio y splits', () => {
  // 1) Split 25:1 en EE.UU. (Tiingo ajusta desde el 9/3) y los CEDEARs se
  //    acreditan el 23/3 (64 → 1.600). El ratio del CEDEAR no cambia (25).
  //    Valor real: 64 CEDEARs ÷ 25 × 4.000 = 1.600 ÷ 25 × 160 = 10.240.
  const splt = () =>
    modelo(
      [compra('2025-11-12', 'SPLT', 64, 64 * 160 * 1000), compra('2026-03-23', 'SPLT', 1536, 0)],
      [cat('SPLT', 25)],
      [historial('SPLT', 4000, 160, ['2026-03-09', 25])],
      { SPLT: 160, SPY: 500 },
    )

  it('split con acreditación demorada: valor continuo antes, entre y después', () => {
    const m = splt()
    for (const f of ['2025-11-30', '2026-02-28', '2026-03-08', '2026-03-09', '2026-03-13', '2026-03-20', '2026-03-23', '2026-03-31', HOY])
      expect([f, valorEn(m, 'SPLT', f)]).toEqual([f, expect.closeTo(10240, 6)])
    // Cierres mensuales (evolución y resultado por período): sin saltos.
    const valores = m.cierres.map((c) => c.posiciones.get('SPLT')!.valor)
    for (const v of valores) expect(v).toBeCloseTo(10240, 6)
  })

  it('split y acreditación el mismo día', () => {
    // 4:1 el 2/3/2026; 10 → 40 CEDEARs ese día; ratio 20 sin cambio. Valor: 10 ÷ 20 × 400 = 200.
    const m = modelo(
      [compra('2025-06-02', 'AAA', 10, 10 * 20 * 1000), compra('2026-03-02', 'AAA', 30, 0)],
      [cat('AAA', 20)],
      [historial('AAA', 400, 100, ['2026-03-02', 4])],
      { AAA: 100, SPY: 500 },
    )
    for (const f of ['2025-12-31', '2026-03-01', '2026-03-02', '2026-03-31', HOY]) expect(valorEn(m, 'AAA', f)).toBeCloseTo(200, 6)
  })

  it('cambio de ratio del CEDEAR sin split en EE.UU.', () => {
    // De 10:1 a 20:1 el 15/5/2026: 50 → 100 CEDEARs; la acción sigue a 300. Valor: 50 ÷ 10 × 300 = 1.500.
    const m = modelo(
      [compra('2025-08-01', 'CCC', 50, 50 * 30 * 1000), compra('2026-05-15', 'CCC', 50, 0)],
      [cat('CCC', 20)],
      [historial('CCC', 300, 300, null)],
      { CCC: 300, SPY: 500 },
    )
    for (const f of ['2025-08-31', '2026-05-14', '2026-05-15', HOY]) expect(valorEn(m, 'CCC', f)).toBeCloseTo(1500, 6)
  })

  it('sin los splits todavía (historial de una versión anterior): «Sin datos» antes del cambio', () => {
    const m = modelo(
      [compra('2025-11-12', 'SPLT', 64, 64 * 160 * 1000), compra('2026-03-23', 'SPLT', 1536, 0)],
      [cat('SPLT', 25)],
      [historial('SPLT', 4000, 160, ['2026-03-09', 25], false)],
      { SPLT: 160, SPY: 500 },
    )
    expect(valorEn(m, 'SPLT', '2026-02-28')).toBeNull()
    expect(valorEn(m, 'SPLT', '2026-03-31')).toBeCloseTo(10240, 6)
    expect(valorEn(m, 'SPLT', HOY)).toBeCloseTo(10240, 6)
  })

  it('SPY con un split: equivalentes y dividendos en acciones de hoy', () => {
    const spy: HistorialTicker = { ...historial('SPY', 400, 200, ['2026-02-02', 2]), dividendos: [['2025-12-15', 2], ['2026-03-16', 1]] }
    const datos: DatosPlanilla = { movimientos: [compra('2025-06-02', 'KO', 10, 4_000_000)], catalogo: [cat('KO', 5), cat('SPY', 20)], errores: [], control: [], relleno: null }
    const m = armarModelo({ datos, precios: { actualizadoEn: 0, ccl: { valor: 1000 }, porTicker: { KO: { precio: 60 }, SPY: { precio: 200 } } } as unknown as PreciosGuardados, historial: new Map([['KO', historial('KO', 60, 60, null)], ['SPY', spy]]), serieCCL: [], hoy: HOY })
    // 4.000 USD a 400 = 10 SPY de antes = 20 de hoy; dividendos: 2 ÷ 2 = 1 y 1 por acción de hoy.
    const p = recorrer(m.movs, '2026-04-30', m.fuentes).posiciones.get('KO')!
    expect(p.spyU).toBeCloseTo(20)
    expect(p.spyDividendos).toBeCloseTo(20 * 1 + 20 * 1)
    for (const f of ['2026-01-30', '2026-02-27']) expect(recorrer(m.movs, f, m.fuentes).posiciones.get('KO')!.spyValor).toBeCloseTo(4000)
  })

  it('splits: factor posterior a una fecha y unión al sumar resultados', () => {
    const h: HistorialTicker = { ticker: 'X', rangos: [], cierres: [], dividendos: [], splits: [['2024-06-10', 10], ['2026-03-09', 25]] }
    expect(factorSplitsDesde(h, '2024-01-01')).toBe(250)
    expect(factorSplitsDesde(h, '2024-06-10')).toBe(25)
    expect(factorSplitsDesde(h, '2026-03-09')).toBe(1)
    // Un historial sin splits (versión anterior) se reemplaza al llegar una respuesta con splits.
    const viejo: HistorialTicker = { ticker: 'X', rangos: [{ desde: '2020-01-01', hasta: '2026-10-31' }], cierres: [['2026-10-30', 1]], dividendos: [] }
    expect(conSplits(viejo)).toBe(false)
    const nuevo = sumarResultado(viejo, { ticker: 'X', desde: '2024-01-01', hasta: '2026-11-30' }, { cierres: [['2026-11-30', 2]], dividendos: [], splits: [['2026-03-09', 25]] })
    expect(nuevo).toEqual({ ticker: 'X', rangos: [{ desde: '2024-01-01', hasta: '2026-11-30' }], cierres: [['2026-11-30', 2]], dividendos: [], splits: [['2026-03-09', 25]] })
  })
})

describe('revisión de cambios de ratio (ventana del archivo)', () => {
  const m = (fecha: string, cantidad: number, montoARS: number) => ({ fecha, operacion: 'Compra' as const, cantidad, montoARS, comisionARS: 0 })

  it('split con demora: el ratio viejo calculado es el mismo', () => {
    const r = revisarRatios([m('2025-11-12', 64, 1), m('2026-03-23', 1536, 0)], 25, [['2026-03-09', 25]])
    expect(r.cambios).toEqual([
      { fecha: '2026-03-23', antes: 64, despues: 1600, ratioNuevo: 25, ratioViejo: 25, split: { fecha: '2026-03-09', factor: 25 }, nota: 'Split 25:1 en EE.UU.; acreditado 14 días después.' },
    ])
    expect(r.splitsSinCambio).toEqual([])
  })

  it('cambio de ratio sin split, split sin compra a cero y splits todavía desconocidos', () => {
    const sin = revisarRatios([m('2025-08-01', 50, 1), m('2026-05-15', 50, 0)], 20, [['2025-12-01', 3]])
    expect(sin.cambios[0]).toMatchObject({ ratioNuevo: 20, ratioViejo: 10, split: null, nota: 'Cambio de ratio del CEDEAR, sin split en EE.UU.' })
    expect(sin.splitsSinCambio).toEqual([{ fecha: '2025-12-01', factor: 3 }])
    // Un split antes de la primera compra no importa.
    expect(revisarRatios([m('2025-08-01', 50, 1)], 20, [['2024-01-02', 2]]).splitsSinCambio).toEqual([])
    const desconocidos = revisarRatios([m('2025-08-01', 50, 1), m('2026-05-15', 50, 0)], 20, undefined)
    expect(desconocidos.splitsConocidos).toBe(false)
    expect(desconocidos.cambios[0]).toMatchObject({ ratioViejo: null, split: null })
  })

  it('split combinado con cambio de ratio del CEDEAR', () => {
    // Split 2:1 y los CEDEARs × 4: el ratio del CEDEAR pasó de 10 a 20.
    const r = revisarRatios([m('2025-01-02', 10, 1), m('2026-02-10', 30, 0)], 20, [['2026-02-09', 2]])
    expect(r.cambios[0]).toMatchObject({ ratioViejo: 10, nota: 'Split 2:1 en EE.UU. y los CEDEARs se multiplicaron por 4: también cambió el ratio del CEDEAR.' })
  })
})
