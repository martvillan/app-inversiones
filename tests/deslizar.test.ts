// Detalle de un papel: deslizar pasa al anterior o siguiente de la lista.
import { describe, expect, it } from 'vitest'
import type { Modelo } from '../src/modelo'
import { ordenPapeles } from '../src/ui/cartera'
import { BORDE, direccionGesto, vecino } from '../src/ui/deslizar'

const ANCHO = 400
const p = (x: number, y = 300) => ({ x, y })

describe('gesto', () => {
  it('izquierda: siguiente; derecha: anterior', () => {
    expect(direccionGesto(p(300), p(200), ANCHO)).toBe('siguiente')
    expect(direccionGesto(p(100), p(200), ANCHO)).toBe('anterior')
  })
  it('corto, diagonal o vertical: nada', () => {
    expect(direccionGesto(p(200), p(150), ANCHO)).toBeNull()
    expect(direccionGesto(p(300, 300), p(200, 380), ANCHO)).toBeNull()
    expect(direccionGesto(p(200, 500), p(210, 200), ANCHO)).toBeNull()
  })
  it('empezado en un borde (gesto «atrás» de Android): nada', () => {
    expect(direccionGesto(p(BORDE - 1), p(200), ANCHO)).toBeNull()
    expect(direccionGesto(p(ANCHO - BORDE + 1), p(200), ANCHO)).toBeNull()
    expect(direccionGesto(p(BORDE), p(BORDE + 100), ANCHO)).toBe('anterior')
  })
})

describe('vecino', () => {
  const l = ['A', 'B', 'C']
  it('anterior y siguiente; en los extremos no da la vuelta', () => {
    expect(vecino(l, 'B', 'siguiente')).toBe('C')
    expect(vecino(l, 'B', 'anterior')).toBe('A')
    expect(vecino(l, 'C', 'siguiente')).toBeNull()
    expect(vecino(l, 'A', 'anterior')).toBeNull()
    expect(vecino(l, 'X', 'siguiente')).toBeNull()
  })
})

describe('orden de la lista de Cartera', () => {
  const pos = (ticker: string, valor: number | null, costo: number, resultado: number | null, abierta = true) => ({ ticker, valor, costo, resultado, dividendos: 0, abierta })
  const m = {
    ahora: {
      posiciones: new Map(
        [pos('MSFT', 300, 200, 100), pos('AAPL', 100, 100, 0), pos('KO', 200, 100, 100), pos('VIEJO', null, 0, null, false), pos('SINP', null, 50, null)].map((x) => [x.ticker, x]),
      ),
    },
  } as unknown as Modelo
  it('A-Z, Tamaño y Resultado; solo papeles abiertos', () => {
    expect(ordenPapeles(m, 'az')).toEqual(['AAPL', 'KO', 'MSFT', 'SINP'])
    expect(ordenPapeles(m, 'tamano')).toEqual(['MSFT', 'KO', 'AAPL', 'SINP'])
    expect(ordenPapeles(m, 'resultado')).toEqual(['KO', 'MSFT', 'AAPL', 'SINP'])
  })
})
