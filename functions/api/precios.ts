// Cloudflare Pages Function: POST /api/precios
// Consulta Finnhub /quote con la clave guardada en el secreto FINNHUB_KEY.
// - Solo acepta pedidos del propio sitio.
// - Hasta 40 tickers por pedido (Cloudflare gratis: hasta 50 subpedidos por invocación).
// - Respeta 60 consultas por minuto a Finnhub.
// - No repite la consulta de un ticker por 15 minutos.
// La clave nunca se devuelve ni se registra.

interface Env {
  FINNHUB_KEY?: string
}

type Resultado = { precio: number; hora: number; desdeCache: boolean } | { error: string }
type Guardado = { precio: number; hora: number } | { error: string }

const MAX_TICKERS = 40
const LIMITE_POR_MINUTO = 60
const TTL_MS = 15 * 60 * 1000
const CONCURRENCIA = 4
const FORMATO_TICKER = /^[A-Z0-9][A-Z0-9.\-]{0,14}$/

// Estado en memoria de esta instancia del worker. Cloudflare puede tener
// varias instancias; por eso también se usa la Cache API (ver abajo).
const memoria = new Map<string, { dato: Guardado; vence: number }>()
const consultas: number[] = []

function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

function cuposLibres(ahora: number): number {
  while (consultas.length && consultas[0] <= ahora - 60_000) consultas.shift()
  return LIMITE_POR_MINUTO - consultas.length
}

function claveCache(origen: string, ticker: string): Request {
  return new Request(`${origen}/__cache/finnhub-quote/${encodeURIComponent(ticker)}`)
}

async function leerCache(origen: string, ticker: string): Promise<Guardado | null> {
  const ahora = Date.now()
  const m = memoria.get(ticker)
  if (m && m.vence > ahora) return m.dato
  try {
    const r = await caches.default.match(claveCache(origen, ticker))
    if (r) {
      const { dato, vence } = (await r.json()) as { dato: Guardado; vence: number }
      if (vence > ahora) {
        memoria.set(ticker, { dato, vence })
        return dato
      }
    }
  } catch {
    // La Cache API puede no estar disponible (p. ej. en *.pages.dev); queda la memoria.
  }
  return null
}

async function guardarCache(origen: string, ticker: string, dato: Guardado): Promise<void> {
  const vence = Date.now() + TTL_MS
  memoria.set(ticker, { dato, vence })
  try {
    await caches.default.put(
      claveCache(origen, ticker),
      new Response(JSON.stringify({ dato, vence }), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${TTL_MS / 1000}` },
      }),
    )
  } catch {
    // ver leerCache
  }
}

/** Devuelve el dato, o null si fue un error transitorio (no se guarda). */
async function consultarFinnhub(ticker: string, clave: string): Promise<{ dato: Guardado; guardar: boolean }> {
  let r: Response
  try {
    r = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(ticker)}`, {
      headers: { 'X-Finnhub-Token': clave, Accept: 'application/json' },
    })
  } catch (e) {
    return { dato: { error: `Finnhub no respondió: ${e instanceof Error ? e.message : String(e)}` }, guardar: false }
  }
  const texto = await r.text()
  if (r.status === 429) return { dato: { error: 'Finnhub: límite de consultas alcanzado (HTTP 429)' }, guardar: false }
  if (r.status === 401 || r.status === 403) {
    return { dato: { error: `Finnhub rechazó la clave (HTTP ${r.status}): revisar el secreto FINNHUB_KEY` }, guardar: false }
  }
  if (!r.ok) return { dato: { error: `Finnhub: HTTP ${r.status} — ${texto.slice(0, 200)}` }, guardar: false }
  let q: { c?: unknown; t?: unknown }
  try {
    q = JSON.parse(texto)
  } catch {
    return { dato: { error: `Finnhub: respuesta no válida — ${texto.slice(0, 200)}` }, guardar: false }
  }
  const c = typeof q.c === 'number' ? q.c : 0
  const t = typeof q.t === 'number' ? q.t : 0
  // Finnhub responde c = 0 cuando no tiene el ticker.
  if (!(c > 0)) return { dato: { error: 'Finnhub no tiene precio para este ticker' }, guardar: true }
  return { dato: { precio: c, hora: t * 1000 }, guardar: true }
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const origen = new URL(request.url).origin

  // Solo pedidos del propio sitio. El navegador siempre manda Origin en un
  // POST y no deja que una página ajena lo falsifique.
  const origenPedido = request.headers.get('Origin')
  const sitio = request.headers.get('Sec-Fetch-Site')
  if (origenPedido !== origen || (sitio !== null && sitio !== 'same-origin')) {
    return json({ error: 'Pedido rechazado: solo se aceptan pedidos desde el propio sitio.' }, 403)
  }
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Usar POST.' }), {
      status: 405,
      headers: { Allow: 'POST', 'Content-Type': 'application/json; charset=utf-8' },
    })
  }
  if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
    return json({ error: 'Content-Type debe ser application/json.' }, 415)
  }

  const clave = env.FINNHUB_KEY
  if (!clave) {
    return json({ error: 'Falta configurar el secreto FINNHUB_KEY en Cloudflare Pages (Settings → Variables and Secrets).' }, 500)
  }

  let cuerpo: unknown
  try {
    cuerpo = await request.json()
  } catch {
    return json({ error: 'El cuerpo no es JSON válido.' }, 400)
  }
  const lista = (cuerpo as { tickers?: unknown })?.tickers
  if (!Array.isArray(lista) || lista.some((t) => typeof t !== 'string')) {
    return json({ error: 'Se espera {"tickers": ["AAPL", ...]}.' }, 400)
  }
  const tickers = [...new Set((lista as string[]).map((t) => t.trim().toUpperCase()))]
  if (tickers.length === 0) return json({ resultados: {} })
  if (tickers.length > MAX_TICKERS) {
    return json({ error: `Máximo ${MAX_TICKERS} tickers por pedido (llegaron ${tickers.length}).` }, 400)
  }

  const resultados: Record<string, Resultado> = {}
  const pendientes: string[] = []
  for (const t of tickers) {
    if (!FORMATO_TICKER.test(t)) {
      resultados[t] = { error: 'Ticker con formato inválido' }
      continue
    }
    const c = await leerCache(origen, t)
    if (c) resultados[t] = 'error' in c ? c : { ...c, desdeCache: true }
    else pendientes.push(t)
  }

  // Consultas a Finnhub respetando el límite por minuto.
  let limiteAlcanzado = false
  let indice = 0
  const trabajador = async () => {
    while (indice < pendientes.length) {
      const t = pendientes[indice++]
      if (limiteAlcanzado || cuposLibres(Date.now()) <= 0) {
        resultados[t] = { error: 'Se alcanzó el límite de 60 consultas por minuto a Finnhub; reintentar en un minuto' }
        continue
      }
      consultas.push(Date.now())
      const { dato, guardar } = await consultarFinnhub(t, clave)
      if ('error' in dato && dato.error.includes('HTTP 429')) limiteAlcanzado = true
      if (guardar) await guardarCache(origen, t, dato)
      resultados[t] = 'error' in dato ? dato : { ...dato, desdeCache: false }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCIA, pendientes.length) }, trabajador))

  return json({ resultados })
}
