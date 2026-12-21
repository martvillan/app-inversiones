// Planificador de pedidos a Tiingo (especificación, sección 4).
// - Primera descarga: todos (Movimientos, SPY y relleno) desde la primera
//   operación hasta el último cierre de mes, de a poco y en orden aleatorio.
// - Sin actualización diaria: una tanda por mes, después de cada cierre de
//   mes, con lo que falte de todos.
// - En cada vuelta la cola se alinea con la lista actual: se sacan los
//   pedidos de tickers que ya no están y se agrega lo que falte (un papel
//   nuevo, una operación más vieja). Un papel propio nunca va solo: se suma
//   relleno hasta que haya al menos tantos como propios (mínimo 5).
// - Operación con fecha no cubierta: solo SPY.
// - Presupuesto propio: 45 por hora y 900 por día. Ante un 429, una hora de pausa.
// Las funciones de este módulo son puras; el ejecutor está en historial.ts.
import { mezclar } from '../relleno'

export const POR_HORA = 45
export const POR_DIA = 900
/**
 * Los rangos empiezan unos días antes de la fecha que se necesita: si esa
 * fecha cae en un día sin mercado, el cierre que vale es el anterior.
 */
export const MARGEN_DIAS = 7
const HORA_MS = 60 * 60 * 1000
const DIA_MS = 24 * HORA_MS

export interface Pedido {
  ticker: string
  desde: string
  hasta: string
}

export interface Cobertura {
  desde: string
  hasta: string
}

export interface EstadoTiingo {
  /** Momento (ms) de cada ticker pedido, de las últimas 24 h. */
  registro: number[]
  /** Pausa tras un 429 (ms). */
  pausaHasta: number
  /** Último cierre de mes ya encolado para todos ('' si nunca). */
  tanda: string
  cola: Pedido[]
  /** Tickers que Tiingo no tiene, con el motivo. */
  sinDatos: Record<string, string>
  /** Resumen del último envío a /api/historial (sin montos). */
  ultimoEnvio: ResumenEnvio | null
  /** Último error de Tiingo o de /api/historial. */
  ultimoError: { momento: number; texto: string } | null
}

export interface ConteoEnvio {
  pedidos: number
  conDatos: number
  vacios: number
  conError: number
}
export interface ResumenEnvio extends ConteoEnvio {
  momento: number
  /** Los mismos números, solo de los papeles propios (Movimientos). */
  propios: ConteoEnvio
}

export const ESTADO_INICIAL: EstadoTiingo = { registro: [], pausaHasta: 0, tanda: '', cola: [], sinDatos: {}, ultimoEnvio: null, ultimoError: null }

/**
 * Estado guardado por cualquier versión de la app, completado con los
 * valores iniciales en lo que falte (una versión nueva puede agregar
 * campos). Nunca descarta lo guardado: la cola y el registro siguen iguales.
 */
export function completarEstado(g: Partial<EstadoTiingo> | null | undefined): EstadoTiingo {
  if (!g || typeof g !== 'object') return ESTADO_INICIAL
  return {
    ...ESTADO_INICIAL,
    ...g,
    registro: Array.isArray(g.registro) ? g.registro : [],
    pausaHasta: typeof g.pausaHasta === 'number' ? g.pausaHasta : 0,
    tanda: typeof g.tanda === 'string' ? g.tanda : '',
    cola: Array.isArray(g.cola) ? g.cola : [],
    sinDatos: g.sinDatos && typeof g.sinDatos === 'object' ? g.sinDatos : {},
    ultimoEnvio: g.ultimoEnvio && typeof g.ultimoEnvio === 'object' ? g.ultimoEnvio : null,
    ultimoError: g.ultimoError && typeof g.ultimoError === 'object' ? g.ultimoError : null,
  }
}

// ---------- Fechas ISO ----------

const aDias = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DIA_MS
const deDias = (d: number) => new Date(d * DIA_MS).toISOString().slice(0, 10)
export const sumarDias = (iso: string, n: number) => deDias(aDias(iso) + n)

/** Último día del mes anterior al de la fecha dada. */
export function finMesAnterior(hoy: string): string {
  return sumarDias(`${hoy.slice(0, 7)}-01`, -1)
}

// ---------- Presupuesto ----------

/** Cuántos tickers se pueden pedir ahora sin pasar los topes propios. */
export function disponibles(e: EstadoTiingo, ahora: number): number {
  if (ahora < e.pausaHasta) return 0
  const hora = e.registro.filter((t) => t > ahora - HORA_MS).length
  const dia = e.registro.filter((t) => t > ahora - DIA_MS).length
  return Math.max(0, Math.min(POR_HORA - hora, POR_DIA - dia))
}

/** Cuándo se libera el próximo lugar (ms), o null si hay lugar ya. */
export function proximoLugar(e: EstadoTiingo, ahora: number): number | null {
  if (disponibles(e, ahora) > 0) return null
  if (ahora < e.pausaHasta) return e.pausaHasta
  const recientes = e.registro.filter((t) => t > ahora - DIA_MS).sort((a, b) => a - b)
  const enHora = recientes.filter((t) => t > ahora - HORA_MS)
  const porHora = enHora.length >= POR_HORA ? enHora[enHora.length - POR_HORA] + HORA_MS : ahora
  const porDia = recientes.length >= POR_DIA ? recientes[recientes.length - POR_DIA] + DIA_MS : ahora
  return Math.max(porHora, porDia)
}

// ---------- Cola ----------

export interface Entrada {
  /** Movimientos ∪ SPY ∪ relleno. */
  tickers: string[]
  /** Los de relleno (incluidos en tickers): cubren a los propios cuando se piden fuera de la tanda mensual. */
  relleno?: string[]
  /** Fecha de la operación más vieja (null si no hay movimientos). */
  primeraFecha: string | null
  /** Fechas de compras y ventas. */
  fechasOperacion: string[]
  hoy: string
  /**
   * Última compra a cero (cambio de ratio) por ticker. Si es posterior a lo
   * descargado, ese papel se pide hasta ayer sin esperar a la tanda mensual,
   * para conocer el split de Tiingo que la explica.
   */
  cambiosRatio?: Record<string, string>
  /** Rangos ya guardados por ticker. */
  cobertura: Record<string, Cobertura[] | undefined>
  azar?: () => number
}

function cubre(rangos: Cobertura[], fecha: string): boolean {
  return rangos.some((r) => r.desde <= fecha && fecha <= r.hasta)
}

/** Mínimo de pedidos de relleno que acompañan a papeles propios pedidos fuera de la tanda mensual. */
export const MIN_RELLENO = 5

/**
 * Lo que le falta a un ticker para tener cierres desde la operación más vieja
 * (menos el margen) hasta `cierre`, según los rangos guardados o en la cola.
 */
export function faltante(ticker: string, rangos: Cobertura[], primeraFecha: string, cierre: string): Pedido | null {
  // El rango que arranca en la primera operación o antes y llega más lejos.
  const c = rangos.filter((r) => r.desde <= primeraFecha).sort((a, b) => (a.hasta < b.hasta ? 1 : -1))[0]
  if (!c) return { ticker, desde: sumarDias(primeraFecha, -MARGEN_DIAS), hasta: cierre }
  if (c.hasta < cierre) return { ticker, desde: sumarDias(c.hasta, 1), hasta: cierre }
  return null
}

/**
 * Alinea la cola con la lista actual y agrega la tanda mensual (o la primera
 * descarga), lo que falte fuera de la tanda (con relleno de cobertura) y los
 * pedidos de SPY por operaciones nuevas. Devuelve un estado nuevo.
 */
export function encolar(e: EstadoTiingo, en: Entrada): EstadoTiingo {
  if (!en.primeraFecha) return e
  const primera = en.primeraFecha
  const lista = new Set(en.tickers)
  const relleno = new Set((en.relleno ?? []).filter((t) => lista.has(t)))
  // Pedidos de tickers que ya no están en la lista (otro archivo, una
  // versión anterior que pedía el catálogo entero, relleno cambiado).
  let cola = e.cola.filter((p) => lista.has(p.ticker))
  const cierre = finMesAnterior(en.hoy)
  let tanda = e.tanda

  if (cierre >= primera) {
    const mensual = tanda < cierre
    const hasta = mensual ? cierre : tanda
    const nuevos: Pedido[] = []
    const ayer = sumarDias(en.hoy, -1)
    let hastaRelleno = hasta
    for (const t of en.tickers) {
      if (e.sinDatos[t]) continue
      // Fuera de la tanda mensual, lo que ya está en la cola cuenta como pedido.
      const rangos = mensual ? (en.cobertura[t] ?? []) : [...(en.cobertura[t] ?? []), ...cola.filter((p) => p.ticker === t)]
      // Compra a cero posterior a lo descargado (o pedido): hasta ayer.
      const cambio = en.cambiosRatio?.[t]
      const extender = !!cambio && cambio > hasta && cambio <= ayer && !cubre(rangos, cambio)
      const f = faltante(t, rangos, primera, extender ? ayer : hasta)
      if (f) nuevos.push(f)
      if (extender) hastaRelleno = ayer
    }
    if (!mensual) {
      // Un papel propio nunca va solo: relleno hasta igualarlos (mínimo 5).
      const propios = nuevos.filter((p) => !relleno.has(p.ticker) && p.ticker !== 'SPY').length
      const conRelleno = nuevos.filter((p) => relleno.has(p.ticker)).length
      let faltan = propios ? Math.max(MIN_RELLENO, propios) - conRelleno : 0
      if (faltan > 0) {
        const ocupados = new Set([...nuevos, ...cola].map((p) => p.ticker))
        const desde = `${hastaRelleno.slice(0, 7)}-01`
        for (const t of mezclar([...relleno].filter((t) => !ocupados.has(t) && !e.sinDatos[t]), en.azar)) {
          if (faltan-- <= 0) break
          nuevos.push({ ticker: t, desde, hasta: hastaRelleno })
        }
      }
    }
    // Lo nuevo reemplaza lo que quedaba pendiente de esos tickers.
    const enNuevos = new Set(nuevos.map((p) => p.ticker))
    cola = [...cola.filter((p) => !enNuevos.has(p.ticker)), ...mezclar(nuevos, en.azar)]
    tanda = hasta
  }

  // Operaciones con fecha no cubierta: solo SPY.
  const rangosSpy: Cobertura[] = [...(en.cobertura.SPY ?? []), ...cola.filter((p) => p.ticker === 'SPY')]
  const faltan = [...new Set(en.fechasOperacion)].filter((f) => f <= en.hoy && !cubre(rangosSpy, f)).sort()
  if (faltan.length) cola.push({ ticker: 'SPY', desde: sumarDias(faltan[0], -MARGEN_DIAS), hasta: faltan[faltan.length - 1] })

  return { ...e, cola, tanda }
}

/** Toma de la cola lo que el presupuesto permite ahora. */
export function siguientes(e: EstadoTiingo, ahora: number): Pedido[] {
  const n = disponibles(e, ahora)
  const vistos = new Set<string>()
  const salida: Pedido[] = []
  // Un ticker no va dos veces en la misma vuelta (las respuestas son por ticker).
  for (const p of e.cola) {
    if (salida.length >= n) break
    if (vistos.has(p.ticker)) continue
    vistos.add(p.ticker)
    salida.push(p)
  }
  return salida
}

/** Resumen para mostrar en la ventana del archivo. */
export interface ResumenHistorial {
  total: number
  completos: number
  pendientes: number
  sinDatos: string[]
  pausaHasta: number | null
  proximo: number | null
}

export function resumen(e: EstadoTiingo, tickers: string[], ahora: number): ResumenHistorial {
  const pendientes = new Set(e.cola.map((p) => p.ticker))
  const sinDatos = tickers.filter((t) => e.sinDatos[t])
  return {
    total: tickers.length,
    completos: tickers.filter((t) => !pendientes.has(t) && !e.sinDatos[t]).length,
    pendientes: pendientes.size,
    sinDatos,
    pausaHasta: ahora < e.pausaHasta ? e.pausaHasta : null,
    proximo: e.cola.length ? proximoLugar(e, ahora) : null,
  }
}

/** Anota los tickers pedidos y descarta lo viejo del registro. */
export function anotarPedidos(e: EstadoTiingo, n: number, ahora: number): EstadoTiingo {
  const registro = [...e.registro.filter((t) => t > ahora - DIA_MS), ...Array<number>(n).fill(ahora)]
  return { ...e, registro }
}

export const UNA_HORA_MS = HORA_MS
