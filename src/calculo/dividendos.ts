// Dividendos por año (especificación 6.1 y 6.3): por papel y año, en
// dólares, con el rendimiento de cada año. Funciones puras.
import type { Mov, Recorrido } from './historia'
import { dividendos12Meses } from './periodos'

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

export interface AnioInvertido {
  anio: string
  /** Total cobrado en el año (u$s); 0 si no cobró nada. */
  usd: number
  /** Costo de lo que se tenía al cierre del año (0 si se vendió todo); null antes de la primera compra. */
  invertido: number | null
  /** 31/12 del año, para pasar lo invertido a pesos; null = hoy (el año en curso). */
  cierre: string | null
  /** usd ÷ invertido, en dólares; null sin cobros o sin nada invertido. */
  rendimiento: number | null
}

/**
 * Gráficos «Total por año» (sin ticker: toda la cartera) y «Por papel y año»:
 * años seguidos, desde el primero con dividendos (de cualquier papel) hasta
 * el actual, con lo cobrado y lo invertido al cierre de cada uno.
 */
export function dividendosEInvertido(e: Entrada, ticker?: string): AnioInvertido[] {
  const tabla = tablaDividendos(e.movs)
  if (!tabla.anios.length) return []
  const actual = e.hoy.slice(0, 4)
  const primero = tabla.anios[tabla.anios.length - 1]
  const ultimo = tabla.anios[0] > actual ? tabla.anios[0] : actual
  const cobrado = ticker === undefined ? tabla.totales : tabla.filas.find((f) => f.ticker === ticker)?.porAnio
  const salida: AnioInvertido[] = []
  for (let y = +primero; y <= +ultimo; y++) {
    const anio = String(y)
    const cierre = anio >= actual ? null : `${anio}-12-31`
    const r = cierre === null ? e.ahora : e.cierres.find((x) => x.fecha === cierre)
    const compradas = [...(r?.posiciones.values() ?? [])].filter((p) => (ticker === undefined || p.ticker === ticker) && p.movimientos.some((m) => m.operacion === 'Compra'))
    const usd = cobrado?.get(anio) ?? 0
    const invertido = compradas.length ? compradas.reduce((a, p) => a + (p.abierta ? p.costo : 0), 0) : null
    salida.push({ anio, usd, invertido, cierre, rendimiento: usd && invertido ? usd / invertido : null })
  }
  return salida
}

/**
 * «Rendimiento por dividendos» (5.1) de toda la cartera: dividendos de los
 * últimos 12 meses de los papeles que hoy se tienen ÷ su costo, en dólares.
 */
export function rendimiento12Meses(e: Entrada): number | null {
  const abiertas = [...e.ahora.posiciones.values()].filter((p) => p.abierta)
  const usd = abiertas.reduce((a, p) => a + dividendos12Meses(e.movs, p.ticker, e.hoy), 0)
  const costo = abiertas.reduce((a, p) => a + p.costo, 0)
  return usd && costo ? usd / costo : null
}

export type ColumnaPapeles = 'papel' | 'total' | 'meses' | 'rendimiento'

/**
 * Orden de la tabla «Por papel»: papel, de la A a la Z; las demás, de mayor a
 * menor; `invertido`, al revés. Por el valor exacto (sin el ruido de sumar
 * decimales); empates, por ticker de la A a la Z; sin valor («—»), siempre al
 * final, también por ticker.
 */
export function ordenarPapeles<T extends { ticker: string; total: number | null; meses: number | null; rendimiento: number | null }>(filas: readonly T[], columna: ColumnaPapeles, invertido: boolean): T[] {
  const az = (a: T, b: T) => a.ticker.localeCompare(b.ticker, 'en')
  if (columna === 'papel') return [...filas].sort((a, b) => (invertido ? az(b, a) : az(a, b)))
  const valor = (f: T) => (f[columna] === null ? null : +f[columna]!.toPrecision(12))
  return [...filas].sort((a, b) => {
    const [x, y] = [valor(a), valor(b)]
    if (x === null || y === null) return x === y ? az(a, b) : x === null ? 1 : -1
    return (invertido ? x - y : y - x) || az(a, b)
  })
}

/** El papel que más cobró en total, en dólares (el elegido al abrir la app); null sin dividendos. */
export const papelQueMasCobro = (movs: readonly Mov[]): string | null => tablaDividendos(movs).filas[0]?.ticker ?? null
