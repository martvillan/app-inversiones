// Historial de cierres diarios por ticker (IndexedDB, almacén "historial")
// y ejecutor del planificador de Tiingo.
import * as db from '../db'
import {
  anotarPedidos,
  encolar,
  completarEstado,
  siguientes,
  UNA_HORA_MS,
  type Cobertura,
  type Entrada,
  type EstadoTiingo,
  type ConteoEnvio,
  type Pedido,
} from './planificador'
import { MAX_POR_PEDIDO, pedirHistorial, type ResultadoHistorial } from './tiingo'

export interface HistorialTicker {
  ticker: string
  /** Rangos pedidos y guardados (ordenados, sin solaparse). */
  rangos: Cobertura[]
  /** [fecha ISO, cierre en USD], ordenado por fecha. */
  cierres: [string, number][]
  /** [fecha ISO, dividendo por acción en USD], ordenado por fecha. */
  dividendos: [string, number][]
  /**
   * [fecha ISO, factor] de cada split que informa Tiingo (25 = split 25:1).
   * Falta en lo guardado por versiones anteriores: ese historial se vuelve a pedir.
   */
  splits?: [string, number][]
}

/** El historial guardado trae los splits (lo de versiones anteriores, no). */
export const conSplits = (h: HistorialTicker | undefined): boolean => !!h && Array.isArray(h.splits)

/**
 * Producto de los factores de split posteriores a una fecha: el cierre sin
 * ajustar de esa fecha ÷ este factor = precio en acciones de hoy.
 */
export function factorSplitsDesde(h: HistorialTicker | undefined, fecha: string): number {
  let f = 1
  for (const [d, x] of h?.splits ?? []) if (d > fecha) f *= x
  return f
}

const CLAVE_ESTADO = 'tiingo'

// ---------- Funciones puras ----------

const sigDia = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)

/** Une rangos que se solapan o se tocan. */
export function unirRangos(rangos: Cobertura[]): Cobertura[] {
  const r = [...rangos].sort((a, b) => (a.desde < b.desde ? -1 : a.desde > b.desde ? 1 : 0))
  const salida: Cobertura[] = []
  for (const x of r) {
    const u = salida[salida.length - 1]
    if (u && x.desde <= sigDia(u.hasta)) {
      if (x.hasta > u.hasta) u.hasta = x.hasta
    } else salida.push({ ...x })
  }
  return salida
}

function unirSerie(a: [string, number][], b: [string, number][]): [string, number][] {
  const m = new Map(a)
  for (const [f, v] of b) m.set(f, v)
  return [...m].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
}

export function sumarResultado(
  h: HistorialTicker | undefined,
  p: Pedido,
  r: { cierres: [string, number][]; dividendos: [string, number][]; splits?: [string, number][] },
): HistorialTicker {
  // Respuesta sin splits (función de una versión anterior): se guarda sin
  // splits, así se vuelve a pedir cuando la función los devuelva.
  if (!Array.isArray(r.splits)) {
    return {
      ticker: p.ticker,
      rangos: unirRangos([...(h?.rangos ?? []), { desde: p.desde, hasta: p.hasta }]),
      cierres: unirSerie(h?.cierres ?? [], r.cierres),
      dividendos: unirSerie(h?.dividendos ?? [], r.dividendos),
    }
  }
  // Lo guardado sin splits (versión anterior) se descarta: se vuelve a pedir entero.
  const previo = conSplits(h) ? h : undefined
  return {
    ticker: p.ticker,
    rangos: unirRangos([...(previo?.rangos ?? []), { desde: p.desde, hasta: p.hasta }]),
    cierres: unirSerie(previo?.cierres ?? [], r.cierres),
    dividendos: unirSerie(previo?.dividendos ?? [], r.dividendos),
    splits: unirSerie(previo?.splits ?? [], r.splits),
  }
}

/**
 * Cierre de un ticker en una fecha: el último cierre de esa fecha o anterior
 * (días sin mercado), siempre que la fecha esté dentro de lo pedido.
 * null = «Sin datos».
 */
export function cierreEn(h: HistorialTicker | undefined, fecha: string): number | null {
  if (!h || !h.rangos.some((r) => r.desde <= fecha && fecha <= r.hasta)) return null
  const c = h.cierres
  let lo = 0
  let hi = c.length - 1
  let r = -1
  while (lo <= hi) {
    const m = (lo + hi) >> 1
    if (c[m][0] <= fecha) {
      r = m
      lo = m + 1
    } else hi = m - 1
  }
  // Más de 10 días sin cierre: no se inventa un valor.
  if (r < 0 || Date.parse(fecha) - Date.parse(c[r][0]) > 10 * 86400000) return null
  return c[r][1]
}

/**
 * Aplica las respuestas al estado: saca de la cola lo resuelto, marca los
 * tickers que Tiingo no tiene y pausa una hora ante un 429.
 */
export function aplicarRespuestas(
  e: EstadoTiingo,
  pedidos: Pedido[],
  resultados: Record<string, ResultadoHistorial>,
  ahora: number,
): { estado: EstadoTiingo; exitos: Pedido[]; errores: string[] } {
  const exitos: Pedido[] = []
  const errores: string[] = []
  const resueltos = new Set<Pedido>()
  const sinDatos = { ...e.sinDatos }
  let pausaHasta = e.pausaHasta
  for (const p of pedidos) {
    const r = resultados[p.ticker]
    if (!r) continue
    if ('error' in r) {
      if (r.limite) pausaHasta = Math.max(pausaHasta, ahora + UNA_HORA_MS)
      else if (r.error === 'Tiingo no tiene este ticker') {
        sinDatos[p.ticker] = r.error
        resueltos.add(p)
      } else errores.push(`${p.ticker}: ${r.error}`)
    } else {
      exitos.push(p)
      resueltos.add(p)
    }
  }
  return { estado: { ...e, cola: e.cola.filter((p) => !resueltos.has(p)), sinDatos, pausaHasta }, exitos, errores }
}

const conteoVacio = (): ConteoEnvio => ({ pedidos: 0, conDatos: 0, vacios: 0, conError: 0 })

/**
 * Cuenta un envío: con datos (al menos un cierre), vacíos (respuesta correcta
 * sin cierres) y con error (cualquier error, o sin respuesta: `resultados`
 * null si falló el llamado entero). Sin montos.
 */
export function contarEnvio(
  lote: Pedido[],
  resultados: Record<string, ResultadoHistorial> | null,
  esPropio: (t: string) => boolean,
): { total: ConteoEnvio; propios: ConteoEnvio } {
  const total = conteoVacio()
  const propios = conteoVacio()
  for (const p of lote) {
    const r = resultados?.[p.ticker]
    const clase: keyof ConteoEnvio = !r || 'error' in r ? 'conError' : r.cierres.length ? 'conDatos' : 'vacios'
    for (const c of esPropio(p.ticker) ? [total, propios] : [total]) {
      c.pedidos++
      c[clase]++
    }
  }
  return { total, propios }
}

const sumarConteo = (a: ConteoEnvio, b: ConteoEnvio): ConteoEnvio => ({
  pedidos: a.pedidos + b.pedidos,
  conDatos: a.conDatos + b.conDatos,
  vacios: a.vacios + b.vacios,
  conError: a.conError + b.conError,
})

// ---------- Con IndexedDB ----------

export async function estadoTiingo(): Promise<EstadoTiingo> {
  return completarEstado(await db.leer<Partial<EstadoTiingo>>(CLAVE_ESTADO))
}

export async function historiales(): Promise<Map<string, HistorialTicker>> {
  const todos = await db.leerTodos<HistorialTicker>('historial')
  return new Map(todos.map((h) => [h.ticker, h]))
}

let enCurso: Promise<ResultadoAvance> | null = null

export interface ResultadoAvance {
  estado: EstadoTiingo
  pedidos: number
  errores: string[]
}

/**
 * Encola lo que corresponda y pide lo que el presupuesto permita. Se llama
 * al abrir la app y al volver a ella; no bloquea la pantalla.
 */
export function avanzarHistorial(entrada: Omit<Entrada, 'cobertura'>, ahora = Date.now()): Promise<ResultadoAvance> {
  if (!enCurso) {
    enCurso = avanzar(entrada, ahora).finally(() => {
      enCurso = null
    })
  }
  return enCurso
}

async function avanzar(entrada: Omit<Entrada, 'cobertura'>, ahora: number): Promise<ResultadoAvance> {
  const hs = await historiales()
  // Lo guardado sin splits (versión anterior) cuenta como no descargado.
  const cobertura = Object.fromEntries([...hs].map(([t, h]) => [t, conSplits(h) ? h.rangos : []]))
  let estado = encolar(await estadoTiingo(), { ...entrada, cobertura })
  await db.guardar(CLAVE_ESTADO, estado)
  const tanda = siguientes(estado, ahora)
  const errores: string[] = []
  let pedidos = 0
  const relleno = new Set(entrada.relleno ?? [])
  const esPropio = (t: string) => !relleno.has(t) && t !== 'SPY'
  let total = conteoVacio()
  let propios = conteoVacio()
  const anotarEnvio = (lote: Pedido[], res: Record<string, ResultadoHistorial> | null, error: string | null) => {
    const c = contarEnvio(lote, res, esPropio)
    total = sumarConteo(total, c.total)
    propios = sumarConteo(propios, c.propios)
    estado = { ...estado, ultimoEnvio: { momento: ahora, ...total, propios } }
    if (error) estado = { ...estado, ultimoError: { momento: ahora, texto: error } }
  }
  for (let i = 0; i < tanda.length; i += MAX_POR_PEDIDO) {
    const lote = tanda.slice(i, i + MAX_POR_PEDIDO)
    estado = anotarPedidos(estado, lote.length, ahora)
    await db.guardar(CLAVE_ESTADO, estado)
    pedidos += lote.length
    let resultados: Record<string, ResultadoHistorial>
    try {
      resultados = await pedirHistorial(lote)
    } catch (e) {
      const texto = e instanceof Error ? e.message : String(e)
      errores.push(texto)
      anotarEnvio(lote, null, texto)
      await db.guardar(CLAVE_ESTADO, estado)
      break
    }
    const r = aplicarRespuestas(estado, lote, resultados, ahora)
    for (const p of r.exitos) {
      const res = resultados[p.ticker]
      if ('error' in res) continue
      const nuevo = sumarResultado(hs.get(p.ticker), p, res)
      hs.set(p.ticker, nuevo)
      await db.guardar(p.ticker, nuevo, 'historial')
    }
    estado = r.estado
    errores.push(...r.errores)
    const conError = lote.map((p) => resultados[p.ticker]).filter((x): x is { error: string } => !!x && 'error' in x)
    const sinRespuesta = lote.filter((p) => !resultados[p.ticker]).map((p) => p.ticker)
    const ultimo = conError.length
      ? `${lote.find((p) => resultados[p.ticker] === conError[conError.length - 1])!.ticker}: ${conError[conError.length - 1].error}`
      : sinRespuesta.length
        ? `/api/historial no respondió por ${sinRespuesta.join(', ')}`
        : null
    anotarEnvio(lote, resultados, ultimo)
    await db.guardar(CLAVE_ESTADO, estado)
    if (estado.pausaHasta > ahora) break
  }
  return { estado, pedidos, errores }
}
