// Cloudflare Pages Function: POST /api/historial
// Cierres diarios (y dividendos en efectivo) de Tiingo, con la clave del
// secreto TIINGO_KEY. La clave nunca se devuelve ni se registra.
// - Solo pedidos del propio sitio.
// - Hasta 10 tickers por pedido, cada uno con su rango de fechas.
// - Tope por instancia por debajo del plan gratis de Tiingo (50/hora).
// - Caché de 12 horas por ticker y rango.
// La app lleva además su propio presupuesto (45 por hora, 900 por día).
import { crearCache, crearLimitador, FORMATO_TICKER, json, validarPedido } from '../../servidor/comun'

interface Env {
  TIINGO_KEY?: string
}

/** splits: [fecha, factor] donde Tiingo informa splitFactor ≠ 1 (por ejemplo, 25 en un split 25:1). */
export type Historial = { cierres: [string, number][]; dividendos: [string, number][]; splits: [string, number][] }
type Resultado = Historial | { error: string; limite?: boolean }

const MAX_TICKERS = 10
const FECHA = /^\d{4}-\d{2}-\d{2}$/
// «tiingo2»: desde que se devuelven los splits (no se reusan respuestas viejas sin splits).
const cache = crearCache<Resultado>('tiingo2', 12 * 60 * 60 * 1000)
const porHora = crearLimitador(45, 60 * 60 * 1000)

/** BRK.B → BRK-B (formato de Tiingo para clases de acciones). */
export const tickerTiingo = (t: string) => t.replace(/\./g, '-')

async function consultar(ticker: string, desde: string, hasta: string, clave: string): Promise<{ dato: Resultado; guardar: boolean }> {
  const url =
    `https://api.tiingo.com/tiingo/daily/${encodeURIComponent(tickerTiingo(ticker))}/prices` +
    `?startDate=${desde}&endDate=${hasta}&resampleFreq=daily&format=json`
  let r: Response
  try {
    r = await fetch(url, { headers: { Authorization: `Token ${clave}`, Accept: 'application/json' } })
  } catch (e) {
    return { dato: { error: `Tiingo no respondió: ${e instanceof Error ? e.message : String(e)}` }, guardar: false }
  }
  const texto = await r.text()
  if (r.status === 429) return { dato: { error: 'Tiingo: límite de consultas alcanzado (HTTP 429)', limite: true }, guardar: false }
  if (r.status === 401 || r.status === 403) {
    return { dato: { error: `Tiingo rechazó la clave (HTTP ${r.status}): revisar el secreto TIINGO_KEY` }, guardar: false }
  }
  if (r.status === 404) return { dato: { error: 'Tiingo no tiene este ticker' }, guardar: true }
  if (!r.ok) return { dato: { error: `Tiingo: HTTP ${r.status} — ${texto.slice(0, 200)}` }, guardar: false }
  let filas: unknown
  try {
    filas = JSON.parse(texto)
  } catch {
    return { dato: { error: `Tiingo: respuesta no válida — ${texto.slice(0, 200)}` }, guardar: false }
  }
  if (!Array.isArray(filas)) {
    const detalle = (filas as { detail?: unknown })?.detail
    return { dato: { error: `Tiingo: ${typeof detalle === 'string' ? detalle : 'respuesta inesperada'}` }, guardar: !!detalle }
  }
  const cierres: [string, number][] = []
  const dividendos: [string, number][] = []
  const splits: [string, number][] = []
  for (const f of filas as { date?: unknown; close?: unknown; divCash?: unknown; splitFactor?: unknown }[]) {
    const fecha = typeof f.date === 'string' ? f.date.slice(0, 10) : ''
    if (!FECHA.test(fecha)) continue
    if (typeof f.close === 'number' && f.close > 0) cierres.push([fecha, f.close])
    if (typeof f.divCash === 'number' && f.divCash > 0) dividendos.push([fecha, f.divCash])
    if (typeof f.splitFactor === 'number' && f.splitFactor > 0 && Math.abs(f.splitFactor - 1) > 1e-9) splits.push([fecha, f.splitFactor])
  }
  return { dato: { cierres, dividendos, splits }, guardar: true }
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const rechazo = validarPedido(request)
  if (rechazo) return rechazo
  const clave = env.TIINGO_KEY
  if (!clave) return json({ error: 'Falta configurar el secreto TIINGO_KEY en Cloudflare Pages (Settings → Variables and Secrets).' }, 500)

  let cuerpo: unknown
  try {
    cuerpo = await request.json()
  } catch {
    return json({ error: 'El cuerpo no es JSON válido.' }, 400)
  }
  const pedidos = (cuerpo as { pedidos?: unknown })?.pedidos
  const valido = (p: unknown): p is { ticker: string; desde: string; hasta: string } => {
    const x = p as Record<string, unknown>
    return (
      !!x &&
      typeof x.ticker === 'string' &&
      FORMATO_TICKER.test(x.ticker) &&
      typeof x.desde === 'string' &&
      typeof x.hasta === 'string' &&
      FECHA.test(x.desde) &&
      FECHA.test(x.hasta) &&
      x.desde <= x.hasta
    )
  }
  if (!Array.isArray(pedidos) || !pedidos.every(valido)) {
    return json({ error: 'Se espera {"pedidos": [{"ticker": "SPY", "desde": "2025-01-01", "hasta": "2025-12-31"}, ...]}.' }, 400)
  }
  if (pedidos.length > MAX_TICKERS) {
    return json({ error: `Máximo ${MAX_TICKERS} tickers por pedido (llegaron ${pedidos.length}).` }, 400)
  }

  const origen = new URL(request.url).origin
  const resultados: Record<string, Resultado & { desdeCache?: boolean }> = {}
  let limite = false
  // De a uno: Tiingo cuenta cada pedido y así se corta apenas responde 429.
  for (const p of pedidos) {
    const k = `${p.ticker}|${p.desde}|${p.hasta}`
    const c = await cache.leer(origen, k)
    if (c) {
      resultados[p.ticker] = { ...c, desdeCache: true }
      continue
    }
    if (limite || porHora.libres() <= 0) {
      resultados[p.ticker] = { error: 'Se alcanzó el límite de consultas por hora a Tiingo; reintentar más tarde', limite: true }
      continue
    }
    porHora.anotar()
    const { dato, guardar } = await consultar(p.ticker, p.desde, p.hasta, clave)
    if ('limite' in dato && dato.limite) limite = true
    if (guardar) await cache.guardar(origen, k, dato)
    resultados[p.ticker] = dato
  }
  return json({ resultados })
}
