// El dibujo del ícono entra completo, con margen, en un recorte redondo.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error módulo .mjs de los scripts, sin tipos
import { alcance, CENTRO, ESCALA_COMUN, ESCALA_MASKABLE, RADIO_DIBUJO, svgComun } from '../scripts/icono-dibujo.mjs'

describe('ícono', () => {
  it('el centro y el radio declarados son los del menor círculo que contiene el dibujo', () => {
    expect(alcance(1)).toBeCloseTo(RADIO_DIBUJO, 0)
    // Correrse del centro en cualquier dirección no achica el alcance.
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
      expect(alcance(1, [CENTRO[0] + dx, CENTRO[1] + dy])).toBeGreaterThan(alcance(1) - 0.05)
  })
  it('maskable: dentro del círculo que muestra Android (radio 40 de 120), con margen', () => {
    expect(alcance(ESCALA_MASKABLE)).toBeLessThanOrEqual(32)
  })
  it('común: dentro del círculo inscripto (60) y de la zona segura de maskable (48)', () => {
    expect(alcance(ESCALA_COMUN)).toBeLessThanOrEqual(46)
  })
  it('public/icono.svg está generado con el diseño actual', () => {
    expect(readFileSync('public/icono.svg', 'utf8')).toBe(svgComun())
  })
})
