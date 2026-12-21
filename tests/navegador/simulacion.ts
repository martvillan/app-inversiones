// Fuentes externas simuladas con los datos inventados del prototipo, para
// probar las pantallas sin salir a internet.
import type { Page, Route } from '@playwright/test'
import { planillaDe, TITULOS_CAT, TITULOS_MOV, type Valor } from '../generar'
import { prototipo } from '../prototipo'

export const P = prototipo()
/**
 * Países en inglés, como en la columna Location de un catálogo real (el
 * prototipo los trae en español): Estados Unidos y Reino Unido en inglés.
 */
export const PAISES_EN_INGLES: Record<string, string> = Object.fromEntries([
  ...Object.entries(P.CAT).filter(([, c]) => c[2] === 'Estados Unidos').map(([t]) => [t, 'United States']),
  ['KO', 'United Kingdom'], // inventado: para probar un segundo país en inglés
])
export const FUERA_DE_MOVIMIENTOS = ['AL30', 'GD30', 'YPFD']
const fechaAR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

/**
 * Planilla .xlsx armada con el catálogo y los movimientos del prototipo, en
 * el formato real: Precio por CEDEAR, Comision como fórmula, Ratio «N:1»
 * (uno guardado como duración, como hace Google Sheets), títulos en la fila 3
 * con texto arriba y filas arrastradas
 * con «Compra» al final.
 */
export function planillaPrototipo(paises: Record<string, string> = PAISES_EN_INGLES): Uint8Array {
  // Títulos en la fila 3, con texto arriba (como la planilla real).
  const mov: Valor[][] = [['Mis inversiones (datos inventados)'], ['', '', 'nota de prueba'], [...TITULOS_MOV]]
  for (const m of P.MOV) {
    const r = mov.length + 1
    if (m.op === 'D') mov.push([fechaAR(m.date), '', m.t, '', '', '', 'Dividendo', String(m.usd)])
    else mov.push([fechaAR(m.date), m.ccl, m.t, (m.ars ?? 0) / m.q!, m.q!, { f: `ROUND(D${r}*E${r}*0.006,2)`, v: m.com ?? 0 }, m.op === 'V' ? 'Venta' : 'Compra', ''])
  }
  for (let i = 0; i < 5; i++) mov.push(['', '', '', '', '', { f: `ROUND(D${mov.length + 1}*E${mov.length + 1}*0.006,2)`, v: 0 }, 'Compra', ''])
  const cat: Valor[][] = [[...TITULOS_CAT]]
  Object.entries(P.CAT).forEach(([t, [empresa, sector, pais, ratio]], i) =>
    cat.push([t, empresa, i === 0 ? { horas: Number(ratio) + 1 / 60 } : `${ratio}:1`, sector, paises[t] ?? pais]),
  )
  // Papeles del Catálogo que no están en Movimientos (como bonos y acciones
  // argentinas): nunca se piden.
  for (const t of FUERA_DE_MOVIMIENTOS) cat.push([t, `Papel ${t}`, '1:1', 'Otro', 'Argentina'])
  return planillaDe(mov, cat)
}

const dias = (desde: string, hasta: string) => {
  const r: string[] = []
  for (let t = Date.parse(desde); t <= Date.parse(hasta); t += 864e5) {
    const d = new Date(t)
    if (d.getUTCDay() % 6) r.push(d.toISOString().slice(0, 10))
  }
  return r
}
const precioBase = (t: string, d: string) => (P.CAT[t] ? P.at(t, d) : 50 + (t.charCodeAt(0) % 20))

export interface Contadores {
  historial: string[]
  precios: string[]
}

/** Intercepta /api/precios, /api/historial, DolarApi, ArgentinaDatos y data912. */
export interface OpcionesHistorial {
  /** Tickers que Tiingo devuelve sin cierres. */
  vacios?: string[]
  /** Tickers con error, y su texto. */
  errores?: Record<string, string>
  /** Cierres sin ajustar propios de algunos tickers (también el precio de hoy). */
  precios?: Record<string, (fecha: string) => number>
  /** Splits en EE.UU. por ticker: [fecha, factor]. */
  splits?: Record<string, [string, number][]>
}

export async function simularFuentes(page: Page, sinPrecio: string[] = [], oh: OpcionesHistorial = {}): Promise<Contadores> {
  const c: Contadores = { historial: [], precios: [] }
  const precioDe = (t: string, d: string) => oh.precios?.[t]?.(d) ?? precioBase(t, d)
  await page.route(/data912/, (r) => r.abort())
  await page.route(/dolarapi\.com/, (r) => r.fulfill({ json: { venta: P.at('CCL', P.HOY), fechaActualizacion: `${P.HOY}T15:00:00Z` } }))
  await page.route(/argentinadatos\.com/, (r) =>
    r.fulfill({ json: dias('2025-01-01', '2026-12-19').map((d) => ({ casa: 'contadoconliqui', compra: 0, venta: Math.round(P.at('CCL', d) * 100) / 100, fecha: d })) }),
  )
  await page.route('**/api/precios', async (r: Route) => {
    const { tickers } = r.request().postDataJSON() as { tickers: string[] }
    c.precios.push(...tickers)
    r.fulfill({
      json: { resultados: Object.fromEntries(tickers.map((t) => [t, sinPrecio.includes(t) ? { error: 'Finnhub: sin datos' } : { precio: precioDe(t, P.HOY), hora: 0, desdeCache: false }])) },
    })
  })
  await page.route('**/api/historial', async (r: Route) => {
    const { pedidos } = r.request().postDataJSON() as { pedidos: { ticker: string; desde: string; hasta: string }[] }
    const resultados: Record<string, unknown> = {}
    for (const p of pedidos) {
      c.historial.push(p.ticker)
      if (oh.errores?.[p.ticker]) {
        resultados[p.ticker] = { error: oh.errores[p.ticker] }
        continue
      }
      resultados[p.ticker] = {
        cierres: oh.vacios?.includes(p.ticker) ? [] : dias(p.desde, p.hasta).map((d) => [d, precioDe(p.ticker, d)]),
        dividendos: p.ticker === 'SPY' ? P.SPYDIV.filter(([d]) => d >= p.desde && d <= p.hasta) : [],
        splits: (oh.splits?.[p.ticker] ?? []).filter(([d]) => d >= p.desde && d <= p.hasta),
      }
    }
    r.fulfill({ json: { resultados } })
  })
  return c
}
