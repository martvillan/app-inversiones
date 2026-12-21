import { afterEach, expect, it, vi } from 'vitest'

// precios.ts guarda en IndexedDB, que en Node no existe.
vi.mock('../src/db', () => ({ guardar: async () => {}, leer: async () => undefined, borrar: async () => {} }))
import { actualizarPrecios } from '../src/precios'

afterEach(() => vi.unstubAllGlobals())

it('los que chocan con el límite de 60 por minuto de Finnhub quedan para reintentar', async () => {
  const lotes: number[] = []
  let consultas = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('/api/precios')) {
        const { tickers } = JSON.parse(String(init?.body)) as { tickers: string[] }
        lotes.push(tickers.length)
        const resultados = Object.fromEntries(
          tickers.map((t) => [t, ++consultas > 60 ? { error: 'Se alcanzó el límite de 60 consultas por minuto a Finnhub; reintentar en un minuto' } : { precio: 10, hora: 0, desdeCache: false }]),
        )
        return new Response(JSON.stringify({ resultados }))
      }
      if (String(url).includes('dolarapi')) return new Response(JSON.stringify({ venta: 1500, fechaActualizacion: '2026-12-21T15:00:00Z' }))
      return new Response('[]') // data912: lista vacía
    }),
  )
  const tickers = Array.from({ length: 90 }, (_, i) => `T${i}`)
  const r = await actualizarPrecios(tickers)
  expect(lotes).toEqual([40, 40, 10])
  expect(Object.keys(r.guardado.porTicker)).toHaveLength(60)
  expect(r.porLimite).toEqual(tickers.slice(60))
})
