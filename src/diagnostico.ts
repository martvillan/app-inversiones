// Diagnóstico de una lectura fallida. Describe lo que llegó del navegador
// (nombre, tipo, tamaño, fecha de modificación y primeros bytes) SIN
// incluir nada del contenido de la planilla.
import { cantidad, fechaHora } from './formato'
import { descripcion } from './xlsx'

export interface DatosArchivo {
  name: string
  type: string
  size: number
  lastModified: number
}

export function hexInicio(bytes: Uint8Array, n = 16): string {
  return Array.from(bytes.subarray(0, n), (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ')
}

export function diagnosticar(
  archivo: DatosArchivo | null,
  bytes: Uint8Array | null,
  error: unknown,
  navegador: string,
  ahora: number,
  extra: { sha256?: string; zip?: string } = {},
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
    if (bytes.length >= 16) l.push(`Últimos 16 bytes: ${hexInicio(bytes.subarray(bytes.length - 16))}`)
    if (extra.sha256) l.push(`SHA-256: ${extra.sha256}`)
    if (extra.zip) l.push(`Zip (lector nativo): ${extra.zip}`)
  } else {
    l.push('Bytes leídos: no se pudieron leer los bytes')
  }
  l.push(`Error: ${descripcion(error)}`)
  l.push(`Navegador: ${navegador}`)
  return l.join('\n')
}
