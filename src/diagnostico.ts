// Diagnóstico de una lectura fallida. Describe lo que llegó del navegador
// (nombre, tipo, tamaño, fecha de modificación y primeros bytes) SIN
// incluir nada del contenido de la planilla.
import { cantidad, fechaHora } from './formato'

export interface DatosArchivo {
  name: string
  type: string
  size: number
  lastModified: number
}

export function hexInicio(bytes: Uint8Array, n = 16): string {
  return Array.from(bytes.subarray(0, n), (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ')
}

function textoError(e: unknown): string {
  if (e instanceof Error || e instanceof DOMException) return `${e.name}: ${e.message}`
  return String(e)
}

export function diagnosticar(
  archivo: DatosArchivo | null,
  bytes: Uint8Array | null,
  error: unknown,
  navegador: string,
  ahora: number,
): string {
  const l: string[] = [`Diagnóstico de lectura — ${fechaHora(ahora)}`]
  if (archivo) {
    l.push(`Archivo: ${archivo.name}`)
    l.push(`Tipo: ${archivo.type || '(vacío)'}`)
    l.push(`Tamaño: ${cantidad(archivo.size)} bytes`)
    l.push(`Modificado: ${archivo.lastModified ? fechaHora(archivo.lastModified) : '(sin dato)'}`)
  } else {
    l.push('Archivo: no se pudo obtener del navegador')
  }
  if (bytes) {
    const difiere = archivo && bytes.length !== archivo.size ? ' (¡distinto del tamaño!)' : ''
    l.push(`Bytes leídos: ${cantidad(bytes.length)}${difiere}`)
    l.push(`Primeros 16 bytes: ${bytes.length ? hexInicio(bytes) : '(ninguno)'}`)
  } else {
    l.push('Bytes leídos: no se pudieron leer los bytes')
  }
  l.push(`Error: ${textoError(error)}`)
  l.push(`Navegador: ${navegador}`)
  return l.join('\n')
}
