import { describe, expect, it } from 'vitest'
import {
  anotarPedidos,
  completarEstado,
  disponibles,
  encolar,
  ESTADO_INICIAL,
  MIN_RELLENO,
  finMesAnterior,
  proximoLugar,
  resumen,
  siguientes,
  type Cobertura,
  type EstadoTiingo,
} from '../src/fuentes/planificador'
import { aplicarRespuestas, cierreEn, contarEnvio, sumarResultado, unirRangos, type HistorialTicker } from '../src/fuentes/historial'
import { RELLENO, tickersAPedir } from '../src/relleno'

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

  it('tanda mensual: solo lo que falta; un papel nuevo se pide ya, acompañado de relleno', () => {
    const cob: Record<string, Cobertura[]> = Object.fromEntries(TICKERS.map((t) => [t, [{ desde: '2024-05-10', hasta: '2026-11-30' }]]))
    let e: EstadoTiingo = { ...ESTADO_INICIAL, tanda: '2026-11-30' }
    const conNuevo = [...TICKERS, 'NUEVO']
    const entrada = { tickers: conNuevo, relleno: [...RELLENO], primeraFecha: '2024-05-10', fechasOperacion: ['2024-05-10'], hoy: '2026-12-28', cobertura: cob }

    // Mismo mes: NUEVO completo, con 5 de relleno (rango corto) para que no vaya solo.
    e = encolar(e, entrada)
    expect(e.tanda).toBe('2026-11-30')
    expect(e.cola.find((p) => p.ticker === 'NUEVO')).toEqual({ ticker: 'NUEVO', desde: '2024-05-03', hasta: '2026-11-30' })
    const cobertura = e.cola.filter((p) => p.ticker !== 'NUEVO')
    expect(cobertura).toHaveLength(MIN_RELLENO)
    for (const p of cobertura) {
      expect(RELLENO).toContain(p.ticker)
      expect(p).toMatchObject({ desde: '2026-11-01', hasta: '2026-11-30' })
    }
    // Otra vuelta: no se repite nada.
    expect(encolar(e, entrada).cola).toEqual(e.cola)

    // Mes siguiente: todos desde el 1/12, y NUEVO completo.
    e = encolar(e, { ...entrada, hoy: '2027-01-02' })
    expect(e.tanda).toBe('2026-12-31')
    expect(e.cola.length).toBe(80)
    expect(e.cola.find((p) => p.ticker === 'NUEVO')).toEqual({ ticker: 'NUEVO', desde: '2024-05-03', hasta: '2026-12-31' })
    expect(e.cola.find((p) => p.ticker === 'SPY')).toEqual({ ticker: 'SPY', desde: '2026-12-01', hasta: '2026-12-31' })
  })

  it('compra a cero posterior a lo descargado: ese papel se pide hasta ayer, con relleno, una sola vez', () => {
    const cob: Record<string, Cobertura[]> = Object.fromEntries(TICKERS.map((t) => [t, [{ desde: '2024-05-10', hasta: '2026-11-30' }]]))
    const e: EstadoTiingo = { ...ESTADO_INICIAL, tanda: '2026-11-30' }
    const t = TICKERS[0]
    const entrada = { tickers: TICKERS, relleno: [...RELLENO], primeraFecha: '2024-05-10', fechasOperacion: ['2024-05-10'], hoy: '2026-12-21', cobertura: cob, cambiosRatio: { [t]: '2026-12-10' } }
    const e2 = encolar(e, entrada)
    expect(e2.cola.find((p) => p.ticker === t)).toEqual({ ticker: t, desde: '2026-12-01', hasta: '2026-12-20' })
    const relleno = e2.cola.filter((p) => p.ticker !== t)
    expect(relleno).toHaveLength(MIN_RELLENO)
    for (const p of relleno) expect(p).toMatchObject({ desde: '2026-12-01', hasta: '2026-12-20' })
    // Otra vuelta: no se repite nada.
    expect(encolar(e2, entrada).cola).toEqual(e2.cola)
    // Ya descargado hasta ayer: al día siguiente no se pide de nuevo.
    const bajado = { ...cob, [t]: [{ desde: '2024-05-10', hasta: '2026-12-20' }] }
    expect(encolar(e, { ...entrada, hoy: '2026-12-22', cobertura: bajado }).cola).toEqual([])
    // Una compra a cero ya cubierta no pide nada.
    expect(encolar(e, { ...entrada, cambiosRatio: { [t]: '2026-11-10' } }).cola).toEqual([])
  })

  it('una cola armada este mes con otra lista se alinea con la actual', () => {
    // Como la dejó una versión anterior (catálogo entero) u otro archivo:
    // tickers que ya no van y otra primera fecha (más nueva).
    const viejos = Array.from({ length: 60 }, (_, i) => `VIEJO${i}`)
    let e = encolar(ESTADO_INICIAL, { tickers: [...viejos, 'SPY', ...RELLENO], relleno: [...RELLENO], primeraFecha: '2025-06-02', fechasOperacion: [], hoy: '2026-12-21', cobertura: {} })
    expect(e.tanda).toBe('2026-11-30')
    // Ya se descargó parte del relleno, desde la fecha vieja.
    const cob: Record<string, Cobertura[]> = Object.fromEntries(RELLENO.slice(0, 20).map((t) => [t, [{ desde: '2025-05-26', hasta: '2026-11-30' }]]))
    e = { ...e, cola: e.cola.filter((p) => !cob[p.ticker]) }

    const propios = CATALOGO.slice(0, 10)
    const tickers = tickersAPedir(propios)
    e = encolar(e, { tickers, relleno: [...RELLENO], primeraFecha: '2024-05-10', fechasOperacion: [], hoy: '2026-12-21', cobertura: cob })
    const enCola = e.cola.map((p) => p.ticker)
    // Nada de la lista vieja; cada ticker de la lista actual una sola vez, desde la operación más vieja.
    expect(enCola.filter((t) => t.startsWith('VIEJO'))).toEqual([])
    expect(new Set(enCola).size).toBe(enCola.length)
    for (const t of [...propios, 'SPY', ...RELLENO]) expect(e.cola.find((p) => p.ticker === t)).toEqual({ ticker: t, desde: '2024-05-03', hasta: '2026-11-30' })
  })

  it('una operación más vieja agregada después: se pide el tramo que falta', () => {
    const cob: Record<string, Cobertura[]> = Object.fromEntries(TICKERS.map((t) => [t, [{ desde: '2024-05-03', hasta: '2026-11-30' }]]))
    const e = encolar({ ...ESTADO_INICIAL, tanda: '2026-11-30' }, { tickers: TICKERS, relleno: [...RELLENO], primeraFecha: '2023-02-01', fechasOperacion: [], hoy: '2026-12-21', cobertura: cob })
    expect(e.cola.length).toBe(TICKERS.length)
    expect(e.cola.every((p) => p.desde === '2023-01-25' && p.hasta === '2026-11-30')).toBe(true)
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

  it('cuenta cada envío: con datos, vacíos y con error, en total y de los papeles propios', () => {
    const lote = ['KO', 'PEP', 'AAPL', 'NUEVO', 'SPY'].map((ticker) => ({ ticker, desde: '2025-01-01', hasta: '2026-11-30' }))
    const propio = (t: string) => t === 'KO' || t === 'NUEVO'
    const c = contarEnvio(
      lote,
      {
        KO: { cierres: [['2025-01-02', 1]], dividendos: [] },
        PEP: { cierres: [], dividendos: [] },
        AAPL: { error: 'Tiingo: HTTP 500', limite: false },
        NUEVO: { error: 'Tiingo no tiene este ticker' },
        // SPY sin respuesta: cuenta como error.
      },
      propio,
    )
    expect(c.total).toEqual({ pedidos: 5, conDatos: 1, vacios: 1, conError: 3 })
    expect(c.propios).toEqual({ pedidos: 2, conDatos: 1, vacios: 0, conError: 1 })
    // Llamado entero fallido: todos con error.
    expect(contarEnvio(lote, null, propio).total).toEqual({ pedidos: 5, conDatos: 0, vacios: 0, conError: 5 })
    // Un estado de una versión anterior no trae los campos nuevos.
    expect(completarEstado({ cola: [], registro: [] })).toMatchObject({ ultimoEnvio: null, ultimoError: null })
  })
})
