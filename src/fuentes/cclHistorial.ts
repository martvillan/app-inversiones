// CCL de fechas pasadas. Fuente: ArgentinaDatos (un solo pedido trae toda la
// historia; se pide como máximo una vez por día). Respaldo: interpolación
// entre los CCL de los movimientos y el CCL de hoy.
import * as db from '../db'

export const URL_ARGENTINADATOS_CCL = 'https://api.argentinadatos.com/v1/cotizaciones/dolares/contadoconliqui'
const CLAVE = 'ccl-historial'
const UN_DIA_MS = 24 * 60 * 60 * 1000
const TIEMPO_MAX_MS = 30000

/** Serie ordenada por fecha: [fecha ISO, venta]. */
export type SerieCCL = [string, number][]

export interface CCLHistorialGuardado {
  serie: SerieCCL
  /** Último intento (exitoso o no), en ms. */
  pedidoEn: number
  /** Último pedido exitoso, en ms. */
  obtenidoEn: number
  error?: string
}

/** Convierte la respuesta de ArgentinaDatos en una serie ordenada. */
export function parsearArgentinaDatos(json: unknown): SerieCCL {
  if (!Array.isArray(json)) throw new Error('ArgentinaDatos: se esperaba una lista')
  const serie: SerieCCL = []
  for (const f of json as Record<string, unknown>[]) {
    const fecha = typeof f?.fecha === 'string' ? f.fecha.slice(0, 10) : ''
    const venta = typeof f?.venta === 'number' ? f.venta : Number(f?.venta)
    if (/^\d{4}-\d{2}-\d{2}$/.test(fecha) && Number.isFinite(venta) && venta > 0) serie.push([fecha, venta])
  }
  serie.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return serie
}

/** Índice del último elemento con fecha ≤ la dada (-1 si no hay). */
export function ultimoHasta<T extends [string, ...unknown[]]>(serie: readonly T[], fecha: string): number {
  let lo = 0
  let hi = serie.length - 1
  let r = -1
  while (lo <= hi) {
    const m = (lo + hi) >> 1
    if (serie[m][0] <= fecha) {
      r = m
      lo = m + 1
    } else hi = m - 1
  }
  return r
}

const dias = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / UN_DIA_MS

/**
 * Interpolación lineal entre puntos conocidos (CCL de los movimientos y de
 * hoy). Antes del primero o después del último, el extremo más cercano.
 */
export function interpolar(puntos: readonly [string, number][], fecha: string): number | null {
  const p = [...puntos].filter(([, v]) => v > 0).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  if (!p.length) return null
  const i = ultimoHasta(p, fecha)
  if (i < 0) return p[0][1]
  if (i === p.length - 1 || p[i][0] === fecha) return p[i][1]
  const [f0, v0] = p[i]
  const [f1, v1] = p[i + 1]
  const t = (dias(fecha) - dias(f0)) / (dias(f1) - dias(f0))
  return v0 + (v1 - v0) * t
}

/**
 * CCL de una fecha: el último valor de ArgentinaDatos en esa fecha o antes;
 * si no hay, la interpolación. null si no hay nada.
 */
export function cclEnFecha(serie: SerieCCL, fecha: string, respaldo: readonly [string, number][]): { valor: number; fuente: 'ArgentinaDatos' | 'interpolación' } | null {
  const i = ultimoHasta(serie, fecha)
  // Si la serie termina mucho antes de la fecha (más de 7 días), mejor interpolar.
  if (i >= 0 && dias(fecha) - dias(serie[i][0]) <= 7) return { valor: serie[i][1], fuente: 'ArgentinaDatos' }
  const v = interpolar(respaldo, fecha)
  return v === null ? null : { valor: v, fuente: 'interpolación' }
}

export async function cclHistorialGuardado(): Promise<CCLHistorialGuardado | undefined> {
  return db.leer<CCLHistorialGuardado>(CLAVE)
}

/**
 * Pide la historia a ArgentinaDatos si hace falta (faltan fechas) y no se
 * pidió en las últimas 24 horas. Devuelve lo guardado.
 */
export async function actualizarCCLHistorial(fechaNecesaria: string | null, ahora = Date.now()): Promise<CCLHistorialGuardado | undefined> {
  const g = await cclHistorialGuardado()
  const ultima = g?.serie.length ? g.serie[g.serie.length - 1][0] : ''
  const falta = !g || (fechaNecesaria !== null && ultima < fechaNecesaria)
  if (!falta || (g && ahora - g.pedidoEn < UN_DIA_MS)) return g
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIEMPO_MAX_MS)
  try {
    const r = await fetch(URL_ARGENTINADATOS_CCL, { signal: ctrl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!r.ok) throw new Error(`HTTP ${r.status} ${r.statusText}`)
    const serie = parsearArgentinaDatos(await r.json())
    if (!serie.length) throw new Error('la lista vino vacía')
    const nuevo: CCLHistorialGuardado = { serie, pedidoEn: ahora, obtenidoEn: ahora }
    await db.guardar(CLAVE, nuevo)
    return nuevo
  } catch (e) {
    const msg = ctrl.signal.aborted ? `sin respuesta después de ${TIEMPO_MAX_MS / 1000} s` : e instanceof Error ? e.message : String(e)
    const nuevo: CCLHistorialGuardado = { serie: g?.serie ?? [], pedidoEn: ahora, obtenidoEn: g?.obtenidoEn ?? 0, error: `ArgentinaDatos ${URL_ARGENTINADATOS_CCL}: ${msg}` }
    await db.guardar(CLAVE, nuevo)
    return nuevo
  } finally {
    clearTimeout(t)
  }
}
