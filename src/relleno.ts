// Tickers de relleno: se piden junto con los del Catálogo para que las
// fuentes externas no puedan deducir la cartera. Son siempre los mismos y
// nunca se muestran en la app.
export const RELLENO: readonly string[] = [
  'AAPL', 'ABBV', 'ABNB', 'ADBE', 'AMD', 'AMZN', 'AVGO', 'BA', 'BABA', 'BAC',
  'BIDU', 'BRK.B', 'C', 'CAT', 'COST', 'CRM', 'CSCO', 'CVX', 'DIS', 'GE',
  'GOOGL', 'GS', 'HD', 'IBM', 'INTC', 'JNJ', 'JPM', 'KO', 'LLY', 'MA',
  'MCD', 'MELI', 'META', 'MMM', 'MRK', 'MSFT', 'NFLX', 'NKE', 'NVDA', 'ORCL',
  'PEP', 'PFE', 'PG', 'QCOM', 'SHOP', 'T', 'TSLA', 'UNH', 'V', 'WMT',
]

export const SPY = 'SPY'

/** Catálogo ∪ SPY ∪ relleno, sin repetidos. */
export function tickersAPedir(catalogo: readonly string[]): string[] {
  return [...new Set([...catalogo.map((t) => t.toUpperCase()), SPY, ...RELLENO])]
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
