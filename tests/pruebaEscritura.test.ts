// Prueba temporal de escritura: contenido inventado y comparación exacta.
import { describe, expect, it } from 'vitest'
import { diferencia, ENCABEZADO, lineasPrueba } from '../src/pruebaEscritura'

const bytes = (s: string) => new TextEncoder().encode(s).length

describe('prueba de escritura', () => {
  it('contenido: encabezado y n líneas, con tildes (UTF-8)', () => {
    const l = lineasPrueba(1000, 1).split('\n')
    expect(l[0]).toBe(ENCABEZADO)
    expect(l).toHaveLength(1002) // encabezado + 1.000 + vacío final
    expect(l[1000]).toBe('1000,1,Prueba de escritura · línea 1000 de 1000 · ñandú')
    const c = lineasPrueba(10, 2)
    expect(c.split('\n')).toHaveLength(12)
    expect(bytes(c)).toBeGreaterThan(c.length) // las tildes ocupan más de un byte
  })

  it('diferencia: igual, distinto y con restos al final', () => {
    const c = lineasPrueba(10, 2)
    expect(diferencia(c, c, bytes(c))).toBeNull()
    expect(diferencia(c, c.replace('línea 3 ', 'linea 3 '), bytes(c) - 1)).toMatch(/primera línea distinta: 4/)
    // Restos de la escritura anterior: el comienzo coincide y sobra el final.
    const restos = c + lineasPrueba(1000, 1).slice(c.length)
    expect(diferencia(c, restos, bytes(restos))).toMatch(/^se esperaban \d+ bytes \(11 líneas\) y se leyeron \d+ bytes/)
    // Mismo texto pero otro tamaño (por ejemplo, bytes de más que el texto no muestra).
    expect(diferencia(c, c, bytes(c) + 3)).toMatch(/se leyeron \d+ bytes/)
  })
})
