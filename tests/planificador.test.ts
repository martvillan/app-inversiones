import { describe, expect, it } from 'vitest'
import {
  anotarPedidos,
  completarEstado,
  disponibles,
  encolar,
  ESTADO_INICIAL,
  finMesAnterior,
  proximoLugar,
  resumen,
  siguientes,
  type Cobertura,
  type EstadoTiingo,
} from '../src/fuentes/planificador'
import { aplicarRespuestas, cierreEn, sumarResultado, unirRangos, type HistorialTicker } from '../src/fuentes/historial'
import { tickersAPedir } from '../src/relleno'

const HORA = 3600_000
const CATALOGO = Array.from({ length: 28 }, (_, i) => `C${i}`)
const TICKERS = tickersAPedir(CATALOGO) // 28 + SPY + 50 de relleno = 79

/** Simula Tiingo: todo pedido sale bien y se guarda como cobertura. */
function simular(e: EstadoTiingo, cob: Record<string, Cobertura[]>, ahora: number): EstadoTiingo {
  const lote = siguientes(e, ahora)
  e = anotarPedidos(e, lote.length, ahora)
  const res = Object.fromEntries(lote.map((p) => [p.ticker, { cierres: [], dividendos: [] }]))
  const r = aplicarRespuestas(e, lote, res, ahora)
  for (const p of r.exitos) cob[p.ticker] = unirRangos([...(cob[p.ticker] ?? []), { desde: p.desde, hasta: p.hasta }])
  return r.estado
}

describe('planificador de Tiingo', () => {
  it('fin del mes anterior', () => {
    expect(finMesAnterior('2026-03-15')).toBe('2026-02-28')
    expect(finMesAnterior('2026-01-01')).toBe('2025-12-31')
  })

  it('primera descarga: se corta en 45 y sigue una hora después', () => {
    const cob: Record<string, Cobertura[]> = {}
    const entrada = { tickers: TICKERS, primeraFecha: '2024-05-10', fechasOperacion: ['2024-05-10'], hoy: '2026-12-21', cobertura: cob }
    let e = encolar(ESTADO_INICIAL, entrada)
    expect(e.cola.length).toBe(79)
    expect(e.tanda).toBe('2026-11-30')
    expect(e.cola.every((p) => p.desde === '2024-05-03' && p.hasta === '2026-11-30')).toBe(true)

    const t0 = Date.UTC(2026, 11, 21, 10)
    e = simular(e, cob, t0)
    expect(e.cola.length).toBe(79 - 45)
    expect(disponibles(e, t0 + 30 * 60_000)).toBe(0)
    expect(proximoLugar(e, t0 + 1000)).toBe(t0 + HORA)
    expect(resumen(e, TICKERS, t0).completos).toBe(45)

    // Volver a abrir la app en la misma hora no pide nada ni duplica la cola.
    e = encolar(e, { ...entrada, cobertura: cob })
    expect(e.cola.length).toBe(34)
    expect(siguientes(e, t0 + 10 * 60_000)).toEqual([])

    e = simular(encolar(e, { ...entrada, cobertura: cob }), cob, t0 + HORA + 1)
    expect(e.cola).toEqual([])
    expect(resumen(e, TICKERS, t0 + HORA + 1).completos).toBe(79)
  })

  it('el orden de la primera descarga es aleatorio y mezcla catálogo con relleno', () => {
    let semilla = 1
    const azar = () => ((semilla = (semilla * 16807) % 2147483647) / 2147483647)
    const e = encolar(ESTADO_INICIAL, { tickers: TICKERS, primeraFecha: '2024-05-10', fechasOperacion: [], hoy: '2026-12-21', cobertura: {}, azar })
    expect(e.cola.map((p) => p.ticker)).not.toEqual(TICKERS)
  })

  it('tanda mensual: solo lo que falta, y un ticker nuevo del catálogo entra recién ahí', () => {
    const cob: Record<string, Cobertura[]> = Object.fromEntries(TICKERS.map((t) => [t, [{ desde: '2024-05-10', hasta: '2026-11-30' }]]))
    let e: EstadoTiingo = { ...ESTADO_INICIAL, tanda: '2026-11-30' }
    const conNuevo = [...TICKERS, 'NUEVO']

    // Mismo mes: el ticker nuevo no se pide suelto.
    e = encolar(e, { tickers: conNuevo, primeraFecha: '2024-05-10', fechasOperacion: ['2024-05-10'], hoy: '2026-12-28', cobertura: cob })
    expect(e.cola).toEqual([])

    // Mes siguiente: todos desde el 1/12, y NUEVO completo.
    e = encolar(e, { tickers: conNuevo, primeraFecha: '2024-05-10', fechasOperacion: ['2024-05-10'], hoy: '2027-01-02', cobertura: cob })
    expect(e.tanda).toBe('2026-12-31')
    expect(e.cola.length).toBe(80)
    expect(e.cola.find((p) => p.ticker === 'NUEVO')).toEqual({ ticker: 'NUEVO', desde: '2024-05-03', hasta: '2026-12-31' })
    expect(e.cola.find((p) => p.ticker === 'SPY')).toEqual({ ticker: 'SPY', desde: '2026-12-01', hasta: '2026-12-31' })
  })

  it('una operación con fecha nueva pide solo SPY', () => {
    const cob: Record<string, Cobertura[]> = Object.fromEntries(TICKERS.map((t) => [t, [{ desde: '2024-05-10', hasta: '2026-11-30' }]]))
    let e: EstadoTiingo = { ...ESTADO_INICIAL, tanda: '2026-11-30' }
    e = encolar(e, { tickers: TICKERS, primeraFecha: '2024-05-10', fechasOperacion: ['2024-05-10', '2026-12-15'], hoy: '2026-12-21', cobertura: cob })
    expect(e.cola).toEqual([{ ticker: 'SPY', desde: '2026-12-08', hasta: '2026-12-15' }])
    // Ya encolado: no se repite.
    e = encolar(e, { tickers: TICKERS, primeraFecha: '2024-05-10', fechasOperacion: ['2024-05-10', '2026-12-15'], hoy: '2026-12-21', cobertura: cob })
    expect(e.cola.length).toBe(1)
  })

  it('ante un 429 se pausa una hora y no se pierde nada de la cola', () => {
    const t0 = Date.UTC(2026, 11, 21, 10)
    let e = encolar(ESTADO_INICIAL, { tickers: ['SPY', 'KO', 'PEP'], primeraFecha: '2025-01-02', fechasOperacion: [], hoy: '2026-12-21', cobertura: {} })
    const lote = siguientes(e, t0)
    e = anotarPedidos(e, lote.length, t0)
    const res = Object.fromEntries(lote.map((p, i) => [p.ticker, i === 0 ? { cierres: [], dividendos: [] } : { error: 'límite', limite: true }]))
    e = aplicarRespuestas(e, lote, res, t0).estado
    expect(e.cola.length).toBe(2)
    expect(disponibles(e, t0 + HORA - 1)).toBe(0)
    expect(disponibles(e, t0 + HORA)).toBe(45)
  })

  it('tope diario de 900', () => {
    const t0 = Date.UTC(2026, 11, 21, 0)
    let e = ESTADO_INICIAL
    for (let h = 0; h < 20; h++) e = anotarPedidos(e, 45, t0 + h * HORA)
    expect(disponibles(e, t0 + 20 * HORA)).toBe(0)
    expect(disponibles(e, t0 + 24 * HORA)).toBe(45)
  })
})

describe('historial guardado', () => {
  const h: HistorialTicker = sumarResultado(undefined, { ticker: 'SPY', desde: '2025-01-01', hasta: '2025-01-31' }, {
    cierres: [['2025-01-02', 100], ['2025-01-03', 101], ['2025-01-06', 103]],
    dividendos: [],
  })
  it('día sin mercado: último cierre anterior; fuera de lo pedido: Sin datos', () => {
    expect(cierreEn(h, '2025-01-04')).toBe(101)
    expect(cierreEn(h, '2025-01-01')).toBeNull()
    expect(cierreEn(h, '2025-02-03')).toBeNull()
  })
  it('suma rangos y cierres sin duplicar', () => {
    const h2 = sumarResultado(h, { ticker: 'SPY', desde: '2025-02-01', hasta: '2025-02-28' }, { cierres: [['2025-02-03', 105]], dividendos: [['2025-02-03', 1.5]] })
    expect(h2.rangos).toEqual([{ desde: '2025-01-01', hasta: '2025-02-28' }])
    expect(cierreEn(h2, '2025-02-03')).toBe(105)
    expect(h2.dividendos).toEqual([['2025-02-03', 1.5]])
  })

  it('un estado guardado por una versión anterior (sin campos nuevos) se completa sin perder la cola ni el registro', () => {
    const cob: Record<string, Cobertura[]> = {}
    const ahora = Date.UTC(2026, 11, 21, 12)
    const entrada = { tickers: TICKERS, primeraFecha: '2024-05-10', fechasOperacion: ['2024-05-10'], hoy: '2026-12-21', cobertura: cob }
    const actual = simular(encolar(ESTADO_INICIAL, entrada), cob, ahora)
    expect(actual.cola.length).toBeGreaterThan(0)
    // Como lo habría guardado una versión que no tenía sinDatos ni tanda.
    const { sinDatos: _s, tanda: _t, ...viejo } = actual
    const e = completarEstado(viejo)
    expect(e.cola).toEqual(actual.cola)
    expect(e.registro).toEqual(actual.registro)
    expect(e.sinDatos).toEqual({})
    // Sin tanda guardada, se vuelve a encolar el mes; lo ya descargado no se repide.
    const siguiente = encolar(e, { ...entrada, cobertura: cob })
    const yaDescargados = new Set(Object.keys(cob))
    expect(siguiente.cola.filter((p) => yaDescargados.has(p.ticker) && p.desde <= '2024-05-10')).toEqual([])
    expect(() => siguientes(siguiente, ahora + HORA + 1)).not.toThrow()
    expect(completarEstado(undefined)).toEqual(ESTADO_INICIAL)
  })
})
