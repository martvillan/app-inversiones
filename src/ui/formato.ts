// Formatos de pantalla (argentinos) y conversión u$s / $.
// null = «Sin datos».
import { prefs } from './estado'

export const SIN_DATOS = 'Sin datos'
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const nf = (min: number, max: number) => new Intl.NumberFormat('es-AR', { minimumFractionDigits: min, maximumFractionDigits: max })
const N0 = nf(0, 0)
const N1 = nf(1, 1)
const N2 = nf(2, 2)
const NMAX1 = nf(0, 1)

/** CCL de una fecha (lo provee el modelo). */
let cclDe: (fecha: string | null) => number | null = () => null
export function usarCCL(f: (fecha: string | null) => number | null) {
  cclDe = f
}

/** Monto en la moneda elegida; fecha = null es hoy. */
export function convertir(usd: number | null, fecha: string | null = null): number | null {
  if (usd === null || !Number.isFinite(usd)) return null
  if (prefs.moneda === 'USD') return usd
  const c = cclDe(fecha)
  return c === null ? null : usd * c
}

export const prefijo = () => (prefs.moneda === 'USD' ? 'u$s ' : '$ ')

/** Por debajo de esto, un monto se muestra como cero: medio centavo en u$s, medio peso en $. */
const umbral = () => (prefs.moneda === 'USD' ? 0.005 : 0.5)

/** Valor absoluto con el formato de la moneda: u$s con centavos, $ sin decimales. */
function absoluto(x: number): string {
  return prefs.moneda === 'USD' ? N2.format(Math.round(Math.abs(x) * 100) / 100) : N0.format(Math.round(Math.abs(x)))
}

/** u$s 1.234,56 / $ 1.234.567, con signo opcional. */
export function dinero(usd: number | null, signo = false, fecha: string | null = null): string {
  const x = convertir(usd, fecha)
  if (x === null) return SIN_DATOS
  const s = x < -umbral() ? '−' : signo && x > umbral() ? '+' : ''
  return s + prefijo() + absoluto(x)
}

/** Para un monto ya convertido. */
export function dineroConvertido(x: number | null): string {
  if (x === null) return SIN_DATOS
  return (x < -umbral() ? '−' : '') + prefijo() + absoluto(x)
}

export function eje(x: number): string {
  const a = Math.abs(x)
  return prefijo() + (a >= 1e6 ? `${NMAX1.format(x / 1e6)} M` : a >= 1e4 ? `${Math.round(x / 1e3)} k` : N0.format(Math.round(x)))
}

export const usd2 = (v: number | null) => (v === null || !Number.isFinite(v) ? SIN_DATOS : `u$s ${N2.format(v)}`)
export const pesos = (v: number | null) => (v === null || !Number.isFinite(v) ? SIN_DATOS : `$ ${N0.format(Math.round(v))}`)
export const numero = (v: number, dec = 0) => nf(0, dec).format(v)

/** 2,3% (sin espacio); con signo opcional. */
export function pct(v: number | null, signo = true): string {
  if (v === null || !Number.isFinite(v)) return SIN_DATOS
  const s = signo && v > 0.0005 ? '+' : v < -0.0005 ? '−' : ''
  return s + N1.format(Math.abs(v * 100)) + '%'
}

/** Clase de color: up (ganancia), down (pérdida), sub (neutro o sin datos). */
/** Recibe montos en u$s (sin convertir): medio centavo o menos es neutro. */
export const clase = (v: number | null) => (v === null ? 'sub' : v > 0.005 ? 'up' : v < -0.005 ? 'down' : 'sub')
export const clasePct = (v: number | null) => (v === null ? 'sub' : v > 0.0005 ? 'up' : v < -0.0005 ? 'down' : 'sub')

export const fecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
export const mesCorto = (iso: string) => `${MESES[+iso.slice(5, 7) - 1]} ${iso.slice(2, 4)}`
export const mesLargo = (iso: string) => `${MESES[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`
export const nombreMes = (i: number) => MESES[i]

/** "05/03/2026 14:07" en hora local. */
export function fechaHora(ms: number | null | undefined): string {
  if (!ms) return ''
  const d = new Date(ms)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function hora(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Fecha local de hoy, ISO. */
export function hoyISO(ahora = new Date()): string {
  const p = (x: number) => String(x).padStart(2, '0')
  return `${ahora.getFullYear()}-${p(ahora.getMonth() + 1)}-${p(ahora.getDate())}`
}
