// Tickers de relleno: se piden junto con los de Movimientos para que las
// fuentes externas no puedan deducir la cartera. Salen de la hoja «Relleno»
// de la planilla o, si no la hay, de esta lista fija. Nunca se muestran.
export const RELLENO: readonly string[] = [
  'AAPL', 'ABBV', 'ABNB', 'ADBE', 'AMD', 'AMZN', 'AVGO', 'BA', 'BABA', 'BAC',
  'BIDU', 'BRK.B', 'C', 'CAT', 'COST', 'CRM', 'CSCO', 'CVX', 'DIS', 'GE',
  'GOOGL', 'GS', 'HD', 'IBM', 'INTC', 'JNJ', 'JPM', 'KO', 'LLY', 'MA',
  'MCD', 'MELI', 'META', 'MMM', 'MRK', 'MSFT', 'NFLX', 'NKE', 'NVDA', 'ORCL',
  'PEP', 'PFE', 'PG', 'QCOM', 'SHOP', 'T', 'TSLA', 'UNH', 'V', 'WMT',
]

export const SPY = 'SPY'

/**
 * Relleno efectivo: el de la hoja «Relleno» (si tiene tickers) o la lista
 * fija, sin los papeles propios ni SPY (esos no cuentan como relleno).
 */
export function rellenoEfectivo(propios: readonly string[], hoja: readonly string[] | null | undefined): { tickers: string[]; origen: 'hoja' | 'fija' } {
  const origen = hoja?.length ? 'hoja' : 'fija'
  const fuera = new Set([...propios.map((t) => t.toUpperCase()), SPY])
  const base = origen === 'hoja' ? hoja! : RELLENO
  return { tickers: [...new Set(base.map((t) => t.toUpperCase()))].filter((t) => !fuera.has(t)), origen }
}

/** Propios (Movimientos) ∪ SPY ∪ relleno, sin repetidos. */
export function tickersAPedir(propios: readonly string[], relleno: readonly string[] = RELLENO): string[] {
  return [...new Set([...propios.map((t) => t.toUpperCase()), SPY, ...relleno.map((t) => t.toUpperCase())])]
}

/** Mezcla al azar (Fisher-Yates) para que el orden no delate nada. */
export function mezclar<T>(lista: readonly T[], azar: () => number = Math.random): T[] {
  const a = [...lista]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
