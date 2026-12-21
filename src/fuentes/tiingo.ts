// Cliente de /api/historial (Tiingo vía Pages Function). Solo pide; cuándo y
// cuánto pedir lo decide el planificador.

export const MAX_POR_PEDIDO = 10 // igual que MAX_TICKERS de functions/api/historial.ts
const TIEMPO_MAX_MS = 60000

export interface PedidoHistorial {
  ticker: string
  desde: string
  hasta: string
}

export type ResultadoHistorial =
  | { cierres: [string, number][]; dividendos: [string, number][]; splits?: [string, number][]; desdeCache?: boolean }
  | { error: string; limite?: boolean }

/** Pide hasta MAX_POR_PEDIDO rangos en un solo llamado. */
export async function pedirHistorial(pedidos: PedidoHistorial[]): Promise<Record<string, ResultadoHistorial>> {
  if (pedidos.length > MAX_POR_PEDIDO) throw new Error(`Máximo ${MAX_POR_PEDIDO} tickers por pedido`)
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIEMPO_MAX_MS)
  try {
    const r = await fetch('/api/historial', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pedidos }),
      signal: ctrl.signal,
      cache: 'no-store',
      credentials: 'omit',
    })
    const texto = await r.text()
    let json: { resultados?: Record<string, ResultadoHistorial>; error?: string }
    try {
      json = JSON.parse(texto)
    } catch {
      throw new Error(`Tiingo (/api/historial): HTTP ${r.status}, la respuesta no es JSON — ${texto.slice(0, 200)}`)
    }
    if (!r.ok || !json.resultados) throw new Error(`Tiingo (/api/historial): HTTP ${r.status} — ${json.error ?? texto.slice(0, 200)}`)
    return json.resultados
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error(`Tiingo (/api/historial): sin respuesta después de ${TIEMPO_MAX_MS / 1000} s`)
    throw e
  } finally {
    clearTimeout(t)
  }
}
