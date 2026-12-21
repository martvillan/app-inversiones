// Totales de cartera (5.2), resultado por período (5.4), filtros de Análisis
// y dividendos de los últimos 12 meses. null = «Sin datos».
import { resultadoPapel, type Mov, type Posicion, type Recorrido } from './historia'

export type Filtro = (p: Posicion) => boolean
export const todos: Filtro = () => true

/** Suma; null si algún sumando es null. */
export function suma<T>(lista: readonly T[], f: (x: T) => number | null): number | null {
  let s = 0
  for (const x of lista) {
    const v = f(x)
    if (v === null || !Number.isFinite(v)) return null
    s += v
  }
  return s
}

export interface TotalesCartera {
  invertido: number
  valor: number | null
  /** Resultado de los papeles actuales, sin dividendos (la tilde no lo cambia). */
  cartera: number | null
  ventas: number
  /** Todos los dividendos cobrados (papeles actuales y vendidos). */
  dividendos: number
  resultado: number | null
  porcentaje: number | null
  /** Papeles en cartera sin precio: quedan fuera del total con su valor y su costo actual. */
  sinPrecio: string[]
}

const finito = (v: number | null): v is number => v !== null && Number.isFinite(v)

/**
 * Totales de la cartera (5.2). Un papel en cartera sin precio queda afuera con
 * su valor y su costo actual (así no aparece una pérdida falsa); lo ya
 * realizado (ventas y dividendos) cuenta igual. Si ningún papel en cartera
 * tiene precio: «Sin datos».
 */
export function totalesCartera(r: Recorrido, conDiv: boolean): TotalesCartera {
  const todas = [...r.posiciones.values()]
  const act = todas.filter((p) => p.abierta)
  const conPrecio = act.filter((p) => finito(p.valor) && finito(p.resultado))
  const faltan = act.filter((p) => !conPrecio.includes(p))
  const sinPrecio = faltan.map((p) => p.ticker).sort()
  const invertido = suma(todas, (p) => p.invertido) ?? 0
  const ventas = suma(todas, (p) => p.realizado) ?? 0
  const dividendos = suma(todas, (p) => p.dividendos) ?? 0
  const ninguno = act.length > 0 && !conPrecio.length
  const valor = ninguno ? null : conPrecio.reduce((a, p) => a + p.valor!, 0)
  const cartera = ninguno ? null : conPrecio.reduce((a, p) => a + p.resultado!, 0)
  const resultado = cartera === null ? null : cartera + ventas + (conDiv ? dividendos : 0)
  const base = invertido - faltan.reduce((a, p) => a + p.costo, 0)
  return { invertido, valor, cartera, ventas, dividendos, resultado, porcentaje: resultado === null || !(base > 0) ? null : resultado / base, sinPrecio }
}

export { resultadoPapel }

export interface ResultadoPeriodo {
  resultado: number
  porcentaje: number | null
}

/**
 * Resultado entre dos cierres: valor al cierre − valor al cierre anterior −
 * compras + ventas (+ dividendos). a = null: desde el principio.
 */
export function resultadoPeriodo(a: Recorrido | null, b: Recorrido, pasa: Filtro, spy: boolean, conDiv: boolean): ResultadoPeriodo | null {
  let va = 0
  let vb = 0
  let compras = 0
  let ventas = 0
  let dv = 0
  for (const p of b.posiciones.values()) {
    if (!pasa(p)) continue
    const q = a?.posiciones.get(p.ticker)
    const vB = spy ? p.spyValor : p.valor
    const vA = q ? (spy ? q.spyValor : q.valor) : 0
    const sB = spy ? p.spyVentas : p.ventas
    const sA = q ? (spy ? q.spyVentas : q.ventas) : 0
    const dB = spy ? p.spyDividendos : p.dividendos
    const dA = q ? (spy ? q.spyDividendos : q.dividendos) : 0
    if (vB === null || vA === null || sB === null || sA === null) return null
    if (conDiv && (dB === null || dA === null)) return null
    vb += vB
    va += vA
    compras += p.compras - (q ? q.compras : 0)
    ventas += sB - sA
    if (conDiv) dv += dB! - dA!
  }
  const g = vb - va - compras + ventas + dv
  const base = va + compras
  return { resultado: g, porcentaje: base ? g / base : null }
}

/** Suma de un campo de las posiciones que pasan el filtro (para los gráficos). */
export function agregado(r: Recorrido, pasa: Filtro, campo: 'valor' | 'spyValor' | 'costo'): number | null {
  return suma([...r.posiciones.values()].filter(pasa), (p) => p[campo])
}

export type Periodo = 'todo' | 'anio' | '12' | '6'

/** Cierres del período elegido (el primero es el punto de partida). */
export function cierresDelPeriodo(todos: readonly Recorrido[], per: Periodo, hoy: string): Recorrido[] {
  if (per === 'todo') return [...todos]
  if (per === 'anio') return todos.filter((x) => x.fecha >= `${+hoy.slice(0, 4) - 1}-12-31`)
  return todos.slice(-(+per + 1))
}

/** Cierres anuales: 31/12 de cada año y hoy. */
export const cierresAnuales = (todos: readonly Recorrido[], hoy: string) => todos.filter((s) => s.fecha.slice(5) === '12-31' || s.fecha === hoy)

const dias = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5

/** Dividendos cobrados en los últimos 12 meses (USD). */
export function dividendos12Meses(movs: readonly Mov[], ticker: string, hoy: string): number {
  const desde = dias(hoy) - 365
  return movs.filter((m) => m.operacion === 'Dividendo' && m.ticker === ticker && dias(m.fecha) > desde && m.fecha <= hoy).reduce((s, m) => s + m.montoUSD, 0)
}
