// Recorrido de los movimientos (especificación, 5.1 a 5.3). Todo en dólares,
// cada operación con su propio CCL. «Sin datos» = null.
import { cambiosDeRatio, esCambioDeRatio, ratioEn, type CambioRatio } from './ratios'

export interface Mov {
  fila: number
  fecha: string
  operacion: 'Compra' | 'Venta' | 'Dividendo'
  ticker: string
  cantidad: number
  montoARS: number
  comisionARS: number
  ccl: number
  montoUSD: number
  /** Split o cambio de ratio (operación «Ratio»): la cantidad puede ser 0 o negativa. */
  ratio?: boolean
}

export interface Fuentes {
  /** Precio en USD de un ticker en una fecha (cierre, o el de hoy). null = Sin datos. */
  precio(ticker: string, fecha: string): number | null
  /** Dividendos de SPY por acción: [fecha, monto], ordenados. */
  dividendosSPY: readonly [string, number][]
  /** Ratio vigente (Catálogo) por ticker. */
  ratio(ticker: string): number
}

export interface Venta {
  ticker: string
  fecha: string
  cantidad: number
  /** Resultado en USD. */
  resultado: number
  fila: number
}

export interface Posicion {
  ticker: string
  /** CEDEARs en tenencia. */
  cantidad: number
  /** Costo de lo que se tiene (USD). */
  costo: number
  /** Total comprado (USD). */
  invertido: number
  /** Resultado de las ventas (USD). */
  realizado: number
  dividendos: number
  /** Compras y ventas acumuladas (USD), para los períodos. */
  compras: number
  ventas: number
  /** SPY equivalentes en tenencia; null si faltó el cierre de SPY de alguna compra. */
  spyU: number | null
  spyRealizado: number | null
  spyDividendos: number | null
  spyVentas: number | null
  primera: string
  movimientos: Mov[]
  cambios: CambioRatio[]
  // Valuación a la fecha del recorrido:
  abierta: boolean
  /** Ratio a la fecha. */
  ratio: number
  /** Valor (USD) o null si falta el precio. */
  valor: number | null
  /** valor − costo (0 si está cerrada). */
  resultado: number | null
  spyValor: number | null
  spyResultado: number | null
}

export interface Recorrido {
  fecha: string
  posiciones: Map<string, Posicion>
  ventas: Venta[]
  advertencias: string[]
}

export const ordenar = (movs: readonly Mov[]) =>
  [...movs].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.fila - b.fila))

const mas = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b)

/**
 * Recorre los movimientos hasta una fecha (inclusive) y valúa a esa fecha.
 * Los movimientos deben venir ordenados (ver ordenar).
 */
export function recorrer(movs: readonly Mov[], hasta: string, f: Fuentes): Recorrido {
  const P = new Map<string, Posicion>()
  const ventas: Venta[] = []
  const advertencias: string[] = []
  const divSPY = f.dividendosSPY
  let iDiv = 0
  // Dividendo de SPY: lo cobra quien tiene SPY equivalentes al empezar ese día.
  const cobrarSPYHasta = (fecha: string, inclusive: boolean) => {
    while (iDiv < divSPY.length && (inclusive ? divSPY[iDiv][0] <= fecha : divSPY[iDiv][0] < fecha)) {
      const monto = divSPY[iDiv][1]
      for (const p of P.values()) {
        if (p.spyU !== null && p.spyDividendos !== null) p.spyDividendos += p.spyU * monto
        else p.spyDividendos = null
      }
      iDiv++
    }
  }

  for (const m of movs) {
    if (m.fecha > hasta) break
    cobrarSPYHasta(m.fecha, true)
    let p = P.get(m.ticker)
    if (!p) {
      p = {
        ticker: m.ticker, cantidad: 0, costo: 0, invertido: 0, realizado: 0, dividendos: 0, compras: 0, ventas: 0,
        spyU: 0, spyRealizado: 0, spyDividendos: 0, spyVentas: 0, primera: m.fecha, movimientos: [], cambios: [],
        abierta: false, ratio: 0, valor: null, resultado: null, spyValor: null, spyResultado: null,
      }
      P.set(m.ticker, p)
    }
    p.movimientos.push(m)
    if (m.operacion === 'Compra') {
      const c = (m.montoARS + m.comisionARS) / m.ccl
      // Un reverse split resta CEDEARs (nunca por debajo de cero).
      p.cantidad = Math.max(0, p.cantidad + m.cantidad)
      p.costo += c
      p.invertido += c
      p.compras += c
      if (m.montoARS && p.spyU !== null) {
        const spy = f.precio('SPY', m.fecha)
        p.spyU = spy ? p.spyU + m.montoARS / m.ccl / spy : null
      }
    } else if (m.operacion === 'Venta') {
      if (m.cantidad > p.cantidad + 1e-9) {
        advertencias.push(`Fila ${m.fila}: la venta de ${m.cantidad} CEDEARs de ${m.ticker} supera la tenencia (${p.cantidad}).`)
      }
      const fr = p.cantidad > 0 ? Math.min(1, m.cantidad / p.cantidad) : 0
      const cs = p.costo * fr
      const neto = (m.montoARS - m.comisionARS) / m.ccl
      p.realizado += neto - cs
      p.ventas += neto
      ventas.push({ ticker: m.ticker, fecha: m.fecha, cantidad: m.cantidad, resultado: neto - cs, fila: m.fila })
      const spy = f.precio('SPY', m.fecha)
      if (p.spyU !== null && spy) {
        const su = p.spyU * fr
        const comision = m.montoARS > 0 ? m.comisionARS / m.montoARS : 0
        const sp = su * spy * (1 - comision)
        p.spyRealizado = mas(p.spyRealizado, sp - cs)
        p.spyVentas = mas(p.spyVentas, sp)
        p.spyU -= su
      } else {
        p.spyU = p.spyRealizado = p.spyVentas = null
      }
      p.cantidad = Math.max(0, p.cantidad - m.cantidad)
      p.costo -= cs
      if (p.cantidad === 0) p.costo = 0
    } else {
      p.dividendos += m.montoUSD
    }
  }
  cobrarSPYHasta(hasta, true)

  const spyHoy = f.precio('SPY', hasta)
  for (const p of P.values()) {
    // Los cambios de ratio posteriores a la fecha también cuentan.
    p.cambios = cambiosDeRatio(movs.filter((m) => m.ticker === p.ticker))
    p.ratio = ratioEn(f.ratio(p.ticker), p.cambios, hasta)
    p.abierta = p.cantidad > 1e-9
    if (p.abierta) {
      const precio = f.precio(p.ticker, hasta)
      p.valor = precio === null || !p.ratio ? null : (p.cantidad * precio) / p.ratio
      p.resultado = p.valor === null ? null : p.valor - p.costo
      p.spyValor = p.spyU === null || !spyHoy ? null : p.spyU * spyHoy
      p.spyResultado = p.spyValor === null ? null : p.spyValor - p.costo
    } else {
      p.valor = 0
      p.resultado = 0
      p.spyValor = p.spyU === null ? null : 0
      p.spyResultado = p.spyU === null ? null : 0
    }
  }
  return { fecha: hasta, posiciones: P, ventas, advertencias }
}

/** Resultado del papel (5.1) y su equivalente en SPY, con o sin dividendos. */
export const resultadoPapel = (p: Posicion, conDiv: boolean) => (p.resultado === null ? null : p.resultado + (conDiv ? p.dividendos : 0))
export const resultadoSPY = (p: Posicion, conDiv: boolean) =>
  p.spyResultado === null || (conDiv && p.spyDividendos === null) ? null : p.spyResultado + (conDiv ? p.spyDividendos! : 0)

export { esCambioDeRatio, ratioEn }
