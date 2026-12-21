// Formatos de montos: u$s con centavos, $ sin decimales, % con un decimal.
import { afterEach, describe, expect, it } from 'vitest'
import { prefs } from '../src/ui/estado'
import { clase, dinero, dineroConvertido, pct, usarCCL } from '../src/ui/formato'

afterEach(() => {
  prefs.moneda = 'USD'
  usarCCL(() => null)
})

describe('montos', () => {
  it('u$s con dos decimales, también en montos chicos', () => {
    expect(dinero(1234.5)).toBe('u$s 1.234,50')
    expect(dinero(0.3, true)).toBe('+u$s 0,30')
    expect(dinero(-12.345, true)).toBe('−u$s 12,35')
    expect(dinero(-0.004, true)).toBe('u$s 0,00')
    expect(dineroConvertido(4.16)).toBe('u$s 4,16')
  })
  it('$ sin decimales', () => {
    prefs.moneda = 'ARS'
    usarCCL(() => 1000)
    expect(dinero(1.2345, true)).toBe('+$ 1.235')
    expect(dinero(0.0003, true)).toBe('$ 0')
    expect(dineroConvertido(1234.56)).toBe('$ 1.235')
  })
  it('color: un dividendo de centavos es ganancia', () => {
    expect(clase(0.3)).toBe('up')
    expect(clase(-0.01)).toBe('down')
    expect(clase(0.004)).toBe('sub')
    expect(clase(null)).toBe('sub')
  })
  it('% con un decimal', () => {
    expect(pct(0.0234)).toBe('+2,3%')
  })
})
