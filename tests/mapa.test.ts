// Escala de violetas del mapa por país (especificación, 6.2). Datos inventados.
import { describe, expect, it } from 'vitest'
import { intensidad, violeta } from '../src/ui/mapa'

const MAYOR = '#7a5cdb'
const MENOR = '#c4b7f2'
const color = (peso: number, max: number) => violeta(intensidad(peso, max))
/** Luminancia relativa (WCAG) de un color «#rrggbb». */
const luz = (hex: string) =>
  [0.2126, 0.7152, 0.0722].reduce((a, k, i) => {
    const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255
    return a + k * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  }, 0)

describe('colores del mapa por país', () => {
  it('el país con mayor % lleva el violeta más oscuro', () => {
    for (const max of [0.756, 0.4, 0.05]) expect(color(max, max)).toBe(MAYOR)
  })
  it('con 1/100 del mayor o menos, el más claro', () => {
    for (const peso of [0.00756, 0.005, 0.0001, 1e-9]) expect(color(peso, 0.756)).toBe(MENOR)
  })
  it('escala logarítmica: con un mayor de 75,6 %, 8,6 % da cerca de 0,53 y 1 % cerca de 0,06', () => {
    expect(intensidad(0.756, 0.756)).toBe(1)
    expect(intensidad(0.086, 0.756)).toBeCloseTo(0.53, 2)
    expect(intensidad(0.01, 0.756)).toBeCloseTo(0.06, 2)
  })
  it('la mezcla es en oklab', () => {
    // Calculado aparte, con color-mix(in oklab, #7a5cdb 50%, #c4b7f2).
    expect(violeta(0.5)).toBe('#9d8be8')
  })
  it('un % mayor nunca es más claro que uno menor', () => {
    const luces = Array.from({ length: 756 }, (_, i) => luz(color((i + 1) / 1000, 0.756)))
    for (let i = 1; i < luces.length; i++) expect(luces[i]).toBeLessThanOrEqual(luces[i - 1])
    expect(luces.at(-1)).toBeLessThan(luces[0])
  })
  it('un solo país lleva el violeta más oscuro', () => {
    expect(color(1, 1)).toBe(MAYOR)
  })
})
