// Fuentes externas simuladas con los datos inventados del prototipo, para
// probar las pantallas sin salir a internet.
import type { Page, Route } from '@playwright/test'
import { planillaDe } from '../generar'
import { prototipo } from '../prototipo'

export const P = prototipo()
const fechaAR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

/** Planilla .xlsx armada con el catálogo y los movimientos del prototipo. */
export function planillaPrototipo(): Uint8Array {
  const mov = [['Fecha', 'Operación', 'Ticker', 'Cantidad', 'Monto ARS', 'Comisión ARS', 'CCL', 'Monto USD']]
  for (const m of P.MOV) {
    if (m.op === 'D') mov.push([fechaAR(m.date), 'Dividendo', m.t, '', '', '', '', String(m.usd)] as never)
    else mov.push([fechaAR(m.date), m.op === 'V' ? 'Venta' : 'Compra', m.t, m.q, m.ars, m.com, m.ccl, ''] as never)
  }
  const cat = [['Ticker', 'Empresa', 'Sector', 'País', 'Ratio'], ...Object.entries(P.CAT).map(([t, c]) => [t, ...c])]
  return planillaDe(mov as never, cat as never)
}

const dias = (desde: string, hasta: string) => {
  const r: string[] = []
  for (let t = Date.parse(desde); t <= Date.parse(hasta); t += 864e5) {
    const d = new Date(t)
    if (d.getUTCDay() % 6) r.push(d.toISOString().slice(0, 10))
  }
  return r
}
const precioDe = (t: string, d: string) => (P.CAT[t] ? P.at(t, d) : 50 + (t.charCodeAt(0) % 20))

export interface Contadores {
  historial: string[]
  precios: string[]
}

/** Intercepta /api/precios, /api/historial, DolarApi, ArgentinaDatos y data912. */
export async function simularFuentes(page: Page): Promise<Contadores> {
  const c: Contadores = { historial: [], precios: [] }
  await page.route(/data912/, (r) => r.abort())
  await page.route(/dolarapi\.com/, (r) => r.fulfill({ json: { venta: P.at('CCL', P.HOY), fechaActualizacion: `${P.HOY}T15:00:00Z` } }))
  await page.route(/argentinadatos\.com/, (r) =>
    r.fulfill({ json: dias('2025-01-01', '2026-12-19').map((d) => ({ casa: 'contadoconliqui', compra: 0, venta: Math.round(P.at('CCL', d) * 100) / 100, fecha: d })) }),
  )
  await page.route('**/api/precios', async (r: Route) => {
    const { tickers } = r.request().postDataJSON() as { tickers: string[] }
    c.precios.push(...tickers)
    r.fulfill({ json: { resultados: Object.fromEntries(tickers.map((t) => [t, { precio: precioDe(t, P.HOY), hora: 0, desdeCache: false }])) } })
  })
  await page.route('**/api/historial', async (r: Route) => {
    const { pedidos } = r.request().postDataJSON() as { pedidos: { ticker: string; desde: string; hasta: string }[] }
    const resultados: Record<string, unknown> = {}
    for (const p of pedidos) {
      c.historial.push(p.ticker)
      resultados[p.ticker] = {
        cierres: dias(p.desde, p.hasta).map((d) => [d, precioDe(p.ticker, d)]),
        dividendos: p.ticker === 'SPY' ? P.SPYDIV.filter(([d]) => d >= p.desde && d <= p.hasta) : [],
      }
    }
    r.fulfill({ json: { resultados } })
  })
  return c
}
