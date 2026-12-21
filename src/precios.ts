// Precios de hoy en USD y CCL de hoy. Fuentes: Finnhub (vía /api/precios),
// data912 y DolarApi. No se agregan otras sin consultar.
import * as db from './db'

const CLAVE_PRECIOS = 'precios'
export const URL_DOLARAPI_CCL = 'https://dolarapi.com/v1/dolares/contadoconliqui'
export const URL_DATA912_USA = 'https://data912.com/live/usa_stocks'
export const URL_DATA912_CCL = 'https://data912.com/live/ccl'
// Igual que MAX_TICKERS de functions/api/precios.ts.
const MAX_POR_PEDIDO = 40
/** Espera antes de reintentar los que chocaron con el límite de Finnhub (60 por minuto). */
export const ESPERA_REINTENTO_MS = 61_000
const TIEMPO_MAX_MS = 20000

export type FuentePrecio = 'Finnhub' | 'data912'

export interface PrecioTicker {
  precio: number
  fuente: FuentePrecio
  /** Cuándo la app obtuvo el dato (ms). */
  obtenidoEn: number
  /** Motivo por el que no se usó Finnhub, si se usó el respaldo. */
  motivoRespaldo?: string
}

export interface DatoCCL {
  valor: number
  fuente: 'DolarApi' | 'data912'
  detalle: string
  obtenidoEn: number
}

export interface PreciosGuardados {
  actualizadoEn: number
  porTicker: Record<string, PrecioTicker>
  ccl: DatoCCL | null
}

export interface ResultadoActualizacion {
  guardado: PreciosGuardados
  /** Tickers que en esta actualización no consiguieron precio nuevo. */
  sinPrecioNuevo: Record<string, string>
  errores: string[]
  cclNuevo: boolean
  /** Tickers que Finnhub no respondió por el límite de 60 por minuto: reintentar en un minuto. */
  porLimite: string[]
}

async function pedir(url: string, init?: RequestInit): Promise<Response> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIEMPO_MAX_MS)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error(`sin respuesta después de ${TIEMPO_MAX_MS / 1000} s`)
    throw e
  } finally {
    clearTimeout(t)
  }
}

function textoError(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`
  return String(e)
}

async function leerJSON(r: Response, quien: string): Promise<unknown> {
  const texto = await r.text()
  if (!r.ok) throw new Error(`${quien}: HTTP ${r.status} ${r.statusText} — ${texto.slice(0, 300)}`)
  try {
    return JSON.parse(texto)
  } catch {
    throw new Error(`${quien}: la respuesta no es JSON — ${texto.slice(0, 200)}`)
  }
}

// ---------- Finnhub (vía Pages Function) ----------

interface RespuestaFuncion {
  resultados: Record<string, { precio: number; hora: number; desdeCache: boolean } | { error: string }>
}

async function finnhub(tickers: string[], errores: string[]): Promise<Map<string, number | string>> {
  const salida = new Map<string, number | string>()
  for (let i = 0; i < tickers.length; i += MAX_POR_PEDIDO) {
    const lote = tickers.slice(i, i + MAX_POR_PEDIDO)
    try {
      const r = await pedir('/api/precios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tickers: lote }),
      })
      const json = (await leerJSON(r, 'Finnhub (/api/precios)')) as RespuestaFuncion
      for (const t of lote) {
        const res = json.resultados?.[t]
        if (!res) salida.set(t, 'la función no devolvió este ticker')
        else if ('error' in res) salida.set(t, res.error)
        else if (typeof res.precio === 'number' && res.precio > 0) salida.set(t, res.precio)
        else salida.set(t, 'la función devolvió un precio no válido')
      }
    } catch (e) {
      const msg = e instanceof Error && e.message.startsWith('Finnhub') ? e.message : `Finnhub (/api/precios): ${textoError(e)}`
      errores.push(msg)
      for (const t of lote) salida.set(t, 'falló el pedido a /api/precios')
    }
  }
  return salida
}

// ---------- data912 ----------

function num(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

/** Busca una propiedad sin importar mayúsculas (p. ej. CCL_mark / ccl_mark). */
function prop(o: Record<string, unknown>, nombre: string): unknown {
  if (nombre in o) return o[nombre]
  const k = Object.keys(o).find((x) => x.toLowerCase() === nombre.toLowerCase())
  return k ? o[k] : undefined
}

/** Lista completa de acciones de EE.UU. en data912 (un solo pedido). */
async function data912Usa(): Promise<Map<string, number>> {
  const r = await pedir(URL_DATA912_USA)
  const json = await leerJSON(r, `data912 ${URL_DATA912_USA}`)
  if (!Array.isArray(json)) throw new Error(`data912 ${URL_DATA912_USA}: se esperaba una lista`)
  const mapa = new Map<string, number>()
  for (const fila of json as Record<string, unknown>[]) {
    const sym = prop(fila, 'symbol')
    if (typeof sym !== 'string') continue
    let p = num(prop(fila, 'c'))
    if (p === null || p <= 0) {
      const bid = num(prop(fila, 'px_bid'))
      const ask = num(prop(fila, 'px_ask'))
      p = bid && ask && bid > 0 && ask > 0 ? (bid + ask) / 2 : null
    }
    if (p !== null && p > 0) mapa.set(sym.toUpperCase(), p)
  }
  return mapa
}

export function mediana(valores: number[]): number | null {
  const v = valores.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b)
  if (!v.length) return null
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}

// ---------- CCL ----------

async function cclDolarApi(): Promise<DatoCCL> {
  const r = await pedir(URL_DOLARAPI_CCL)
  const json = (await leerJSON(r, `DolarApi ${URL_DOLARAPI_CCL}`)) as Record<string, unknown>
  const venta = num(json.venta)
  if (venta === null || venta <= 0) throw new Error(`DolarApi: el campo "venta" no es válido (${JSON.stringify(json.venta)})`)
  const fecha = typeof json.fechaActualizacion === 'string' ? ` (actualizado por DolarApi: ${json.fechaActualizacion})` : ''
  return { valor: venta, fuente: 'DolarApi', detalle: `contado con liqui, venta${fecha}`, obtenidoEn: Date.now() }
}

async function cclData912(): Promise<DatoCCL> {
  const r = await pedir(URL_DATA912_CCL)
  const json = await leerJSON(r, `data912 ${URL_DATA912_CCL}`)
  if (!Array.isArray(json)) throw new Error(`data912 ${URL_DATA912_CCL}: se esperaba una lista`)
  const marks = (json as Record<string, unknown>[]).map((f) => num(prop(f, 'CCL_mark'))).filter((x): x is number => x !== null)
  const m = mediana(marks)
  if (m === null) throw new Error(`data912 ${URL_DATA912_CCL}: ningún papel trae CCL_mark válido`)
  return { valor: m, fuente: 'data912', detalle: `mediana de CCL_mark de ${marks.filter((x) => x > 0).length} papeles`, obtenidoEn: Date.now() }
}

// ---------- Orquestación ----------

export async function preciosGuardados(): Promise<PreciosGuardados | undefined> {
  return db.leer<PreciosGuardados>(CLAVE_PRECIOS)
}

/** Pide precios de TODOS los tickers dados y el CCL. Guarda lo obtenido. */
export async function actualizarPrecios(tickers: string[]): Promise<ResultadoActualizacion> {
  const errores: string[] = []
  const anterior = (await preciosGuardados()) ?? { actualizadoEn: 0, porTicker: {}, ccl: null }
  const ahora = Date.now()
  const nuevos: Record<string, PrecioTicker> = {}
  const unicos = [...new Set(tickers.map((t) => t.toUpperCase()))]

  // CCL en paralelo con los precios.
  const promesaCCL = (async (): Promise<DatoCCL | null> => {
    try {
      return await cclDolarApi()
    } catch (e) {
      errores.push(e instanceof Error && e.message.startsWith('DolarApi') ? e.message : `DolarApi ${URL_DOLARAPI_CCL}: ${textoError(e)}`)
    }
    try {
      return await cclData912()
    } catch (e) {
      errores.push(e instanceof Error && e.message.startsWith('data912') ? e.message : `data912 ${URL_DATA912_CCL}: ${textoError(e)}`)
    }
    return null
  })()

  const faltan = new Map<string, string>() // ticker → motivo Finnhub
  const porLimite: string[] = []
  if (unicos.length) {
    const fh = await finnhub(unicos, errores)
    for (const t of unicos) {
      const v = fh.get(t)
      if (typeof v === 'number') nuevos[t] = { precio: v, fuente: 'Finnhub', obtenidoEn: ahora }
      else {
        faltan.set(t, v ?? 'sin dato')
        if (typeof v === 'string' && /límite/i.test(v)) porLimite.push(t)
      }
    }
  }

  const sinPrecioNuevo: Record<string, string> = {}
  if (faltan.size) {
    try {
      const lista = await data912Usa()
      for (const [t, motivo] of faltan) {
        const p = lista.get(t)
        if (p !== undefined) nuevos[t] = { precio: p, fuente: 'data912', obtenidoEn: ahora, motivoRespaldo: `Finnhub: ${motivo}` }
        else sinPrecioNuevo[t] = `Finnhub: ${motivo}. data912: no figura en la lista.`
      }
    } catch (e) {
      const msg = e instanceof Error && e.message.startsWith('data912') ? e.message : `data912 ${URL_DATA912_USA}: ${textoError(e)}`
      errores.push(msg)
      for (const [t, motivo] of faltan) sinPrecioNuevo[t] = `Finnhub: ${motivo}. data912: falló el pedido.`
    }
  }

  const cclNuevo = await promesaCCL
  const guardado: PreciosGuardados = {
    actualizadoEn: Object.keys(nuevos).length || cclNuevo ? ahora : anterior.actualizadoEn,
    porTicker: { ...anterior.porTicker, ...nuevos },
    ccl: cclNuevo ?? anterior.ccl,
  }
  await db.guardar(CLAVE_PRECIOS, guardado)
  return { guardado, sinPrecioNuevo, errores, cclNuevo: !!cclNuevo, porLimite }
}
