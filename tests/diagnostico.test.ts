import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { diagnosticar, hexInicio } from '../src/diagnostico'
import { fechaHora } from '../src/formato'
import { leerHojas } from '../src/xlsx'

const archivo = { name: 'cartera.xlsx', type: '', size: 9142, lastModified: Date.UTC(2026, 11, 19, 21, 7, 17) }
const ahora = Date.UTC(2026, 11, 20, 10, 0, 0)

describe('diagnosticar', () => {
  it('describe el archivo, sus primeros bytes y el error, sin contenido', () => {
    const bytes = new Uint8Array(readFileSync('ejemplo/google-sheets-android.xlsx'))
    const t = diagnosticar(archivo, bytes, new Error('Couldn\'t unzip'), 'NavegadorDePrueba/1.0', ahora)
    expect(t).toContain('Archivo: cartera.xlsx')
    expect(t).toContain('Tipo: (vacío)')
    expect(t).toContain('Tamaño: 9.142 bytes')
    expect(t).toContain(`Modificado: ${fechaHora(archivo.lastModified)}`)
    expect(t).toContain('Bytes leídos: 9.142\n')
    expect(t).toContain('Primeros 16 bytes: 50 4B 03 04 14 00 08 08')
    expect(t).toContain("Error: Error: Couldn't unzip")
    expect(t).toContain('Navegador: NavegadorDePrueba/1.0')
    // Nada del contenido de la planilla.
    expect(t).not.toMatch(/AAPL|Movimientos|Catálogo/)
    expect(t).toMatch(/Últimos 16 bytes: (?:[0-9A-F]{2} ){15}[0-9A-F]{2}\n/)
    expect(t.split('\n')).toHaveLength(10)
  })

  it('incluye SHA-256, la verificación del zip y la causa encadenada del error', () => {
    const causa = Object.assign(new Error('invalid zip data'), { code: 13 })
    const e = Object.assign(new Error("Couldn't unzip `.xlsx` file contents", { cause: causa }), { name: 'InvalidInputError', code: 'INVALID_ZIP' })
    const t = diagnosticar(archivo, new Uint8Array(20), e, 'N', ahora, { sha256: 'abc123', zip: 'OK, 15 entradas' })
    expect(t).toContain('SHA-256: abc123')
    expect(t).toContain('Zip (lector nativo):\nOK, 15 entradas')
    expect(t).toContain("Error: InvalidInputError: Couldn't unzip `.xlsx` file contents [code INVALID_ZIP] ← causa: Error: invalid zip data [code 13]")
  })

  it('marca si los bytes leídos no coinciden con el tamaño', () => {
    const t = diagnosticar(archivo, new Uint8Array(100), new Error('x'), 'N', ahora)
    expect(t).toContain('Bytes leídos: 100 (¡distinto del tamaño!)')
  })

  it('indica cuando no se pudieron leer los bytes ni obtener el archivo', () => {
    const e = new DOMException('El archivo no existe', 'NotFoundError')
    const t = diagnosticar(null, null, e, 'N', ahora)
    expect(t).toContain('Archivo: no se pudo obtener del navegador')
    expect(t).toContain('Bytes leídos: no se pudieron leer los bytes')
    expect(t).toContain('Error: NotFoundError: El archivo no existe')
  })

  it('hexInicio', () => {
    expect(hexInicio(new Uint8Array([0, 255, 16]))).toBe('00 FF 10')
  })
})

it('un archivo cortado reproduce el error de la librería', async () => {
  const b = new Uint8Array(readFileSync('ejemplo/google-sheets-android.xlsx'))
  await expect(leerHojas(b.subarray(0, 4000))).rejects.toThrow()
})
