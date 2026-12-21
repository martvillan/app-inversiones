import { afterEach, describe, expect, it, vi } from 'vitest'
import { cclEnFecha, interpolar, parsearArgentinaDatos, ultimoHasta } from '../src/fuentes/cclHistorial'
import { mezclar, RELLENO, tickersAPedir } from '../src/relleno'
import { onRequest, tickerTiingo } from '../functions/api/historial'

describe('relleno', () => {
  it('son 50 fijos, sin repetidos, y se suman a los papeles de Movimientos y SPY', () => {
    expect(RELLENO.length).toBe(50)
    expect(new Set(RELLENO).size).toBe(50)
    const t = tickersAPedir(['xyz', 'AAPL'])
    expect(t).toContain('XYZ')
    expect(t).toContain('SPY')
    expect(t.length).toBe(52) // AAPL ya está en el relleno
  })
  it('mezclar no pierde ni agrega elementos', () => {
    const m = mezclar(RELLENO)
    expect([...m].sort()).toEqual([...RELLENO].sort())
  })
})

describe('CCL histórico', () => {
  const serie = parsearArgentinaDatos([
    { casa: 'contadoconliqui', compra: 1, venta: 1200, fecha: '2025-03-04' },
    { casa: 'contadoconliqui', compra: 1, venta: 1100, fecha: '2025-03-03' },
    { casa: 'contadoconliqui', compra: 1, venta: 'x', fecha: '2025-03-05' },
  ])
  it('ordena y descarta filas no válidas', () => {
    expect(serie).toEqual([['2025-03-03', 1100], ['2025-03-04', 1200]])
    expect(ultimoHasta(serie, '2025-03-02')).toBe(-1)
    expect(ultimoHasta(serie, '2025-03-08')).toBe(1)
  })
  it('usa el último valor anterior (fin de semana)', () => {
    expect(cclEnFecha(serie, '2025-03-08', [])).toEqual({ valor: 1200, fuente: 'ArgentinaDatos' })
  })
  it('sin serie, interpola entre los CCL conocidos', () => {
    const puntos: [string, number][] = [['2025-01-01', 1000], ['2025-01-11', 1100]]
    expect(interpolar(puntos, '2025-01-06')).toBeCloseTo(1050)
    expect(interpolar(puntos, '2024-12-01')).toBe(1000)
    expect(interpolar(puntos, '2025-02-01')).toBe(1100)
    expect(cclEnFecha([], '2025-01-06', puntos)?.fuente).toBe('interpolación')
    expect(cclEnFecha([], '2025-01-06', [])).toBeNull()
  })
})

describe('/api/historial', () => {
  afterEach(() => vi.unstubAllGlobals())
  const pedido = (cuerpo: unknown, origen = 'https://app.example') =>
    new Request('https://app.example/api/historial', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origen, 'Sec-Fetch-Site': 'same-origin' },
      body: JSON.stringify(cuerpo),
    })
  const llamar = (req: Request, env: Record<string, string> = { TIINGO_KEY: 'prueba' }) => (onRequest as any)({ request: req, env })

  it('BRK.B se pide como BRK-B', () => expect(tickerTiingo('BRK.B')).toBe('BRK-B'))

  it('rechaza otro origen y más de 10 tickers', async () => {
    expect((await llamar(pedido({ pedidos: [] }, 'https://otro.example'))).status).toBe(403)
    const once = Array.from({ length: 11 }, (_, i) => ({ ticker: `T${i}`, desde: '2025-01-01', hasta: '2025-01-31' }))
    expect((await llamar(pedido({ pedidos: once }))).status).toBe(400)
  })

  it('sin secreto avisa sin llamar a Tiingo', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const r = await llamar(pedido({ pedidos: [] }), {})
    expect(r.status).toBe(500)
    expect(f).not.toHaveBeenCalled()
  })

  it('devuelve cierres, dividendos y splits, manda la clave solo en el encabezado, y corta en 429', async () => {
    const f = vi.fn(async (url: string, init: RequestInit) => {
      expect((init.headers as Record<string, string>).Authorization).toBe('Token prueba')
      expect(url).not.toContain('prueba')
      if (url.includes('/BAD/')) return new Response('{"detail":"limit"}', { status: 429 })
      return new Response(
        JSON.stringify([
          { date: '2025-01-02T00:00:00+00:00', close: 100.5, divCash: 0, splitFactor: 1 },
          { date: '2025-01-03T00:00:00+00:00', close: 101, divCash: 1.2, splitFactor: 1 },
          { date: '2025-01-06T00:00:00+00:00', close: 4, divCash: 0, splitFactor: 25 },
        ]),
      )
    })
    vi.stubGlobal('fetch', f)
    const r = await llamar(
      pedido({
        pedidos: [
          { ticker: 'SPY', desde: '2025-01-01', hasta: '2025-01-31' },
          { ticker: 'BAD', desde: '2025-01-01', hasta: '2025-01-31' },
          { ticker: 'KO', desde: '2025-01-01', hasta: '2025-01-31' },
        ],
      }),
    )
    const { resultados } = await r.json()
    expect(resultados.SPY).toEqual({ cierres: [['2025-01-02', 100.5], ['2025-01-03', 101], ['2025-01-06', 4]], dividendos: [['2025-01-03', 1.2]], splits: [['2025-01-06', 25]] })
    expect(resultados.BAD.limite).toBe(true)
    expect(resultados.KO.limite).toBe(true) // después de un 429 no se sigue pidiendo
    expect(f).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(resultados)).not.toContain('prueba')
  })
})
