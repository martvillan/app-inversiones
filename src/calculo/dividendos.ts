// Dividendos por año (especificación 6.1 y 6.3): por papel y año, en
// dólares, con el rendimiento de cada año. Funciones puras.
import type { Mov, Recorrido } from './historia'

export interface AnioDividendos {
  anio: string
  /** Total cobrado en el año (u$s). */
  usd: number
  /** Costo de la posición al cierre del año (el actual, en el año en curso); null si estaba cerrada. */
  costo: number | null
  /** usd ÷ costo; null sin costo. */
  rendimiento: number | null
}

interface Entrada {
  hoy: string
  movs: readonly Mov[]
  /** Cierres de mes (con el 31/12 de cada año) y hoy. */
  cierres: readonly Recorrido[]
  ahora: Recorrido
}

/** Total cobrado por papel y año (u$s): ticker → año → total. */
export function totalesPorAnio(movs: readonly Mov[]): Map<string, Map<string, number>> {
  const r = new Map<string, Map<string, number>>()
  for (const m of movs) {
    if (m.operacion !== 'Dividendo') continue
    const y = m.fecha.slice(0, 4)
    if (!r.has(m.ticker)) r.set(m.ticker, new Map())
    const t = r.get(m.ticker)!
    t.set(y, (t.get(y) ?? 0) + m.montoUSD)
  }
  return r
}

/** Costo de la posición al cierre de un año (31/12, o hoy en el año en curso). */
function costoAlCierre(e: Entrada, ticker: string, anio: string): number | null {
  const r = anio === e.hoy.slice(0, 4) ? e.ahora : e.cierres.find((x) => x.fecha === `${anio}-12-31`)
  const p = r?.posiciones.get(ticker)
  return p && p.abierta && p.costo > 0 ? p.costo : null
}

/** «Dividendos por año» del detalle de un papel: los años más recientes primero. */
export function dividendosPorAnio(e: Entrada, ticker: string): AnioDividendos[] {
  const t = totalesPorAnio(e.movs).get(ticker)
  if (!t) return []
  return [...t]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([anio, usd]) => {
      const costo = costoAlCierre(e, ticker, anio)
      return { anio, usd, costo, rendimiento: costo ? usd / costo : null }
    })
}

export interface TablaDividendos {
  /** Años con dividendos, del más reciente al más viejo. */
  anios: string[]
  /** Un papel por fila (también vendidos), por total cobrado de mayor a menor. */
  filas: { ticker: string; porAnio: Map<string, number>; total: number }[]
  /** Total de cada año, y el total general. */
  totales: Map<string, number>
  total: number
}

/** Tabla de la pestaña Dividendos: papeles en filas y años en columnas (u$s). */
export function tablaDividendos(movs: readonly Mov[]): TablaDividendos {
  const t = totalesPorAnio(movs)
  const anios = [...new Set([...t.values()].flatMap((m) => [...m.keys()]))].sort().reverse()
  const filas = [...t]
    .map(([ticker, porAnio]) => ({ ticker, porAnio, total: [...porAnio.values()].reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.total - a.total || a.ticker.localeCompare(b.ticker))
  const totales = new Map(anios.map((y) => [y, filas.reduce((a, f) => a + (f.porAnio.get(y) ?? 0), 0)]))
  return { anios, filas, totales, total: filas.reduce((a, f) => a + f.total, 0) }
}
