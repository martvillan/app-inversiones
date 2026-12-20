// Lector de .zip propio, usado como RESPALDO cuando read-excel-file (fflate)
// no puede descomprimir el archivo. Usa el descompresor nativo del navegador
// (DecompressionStream 'deflate-raw'), toma los tamaños del directorio
// central (así funcionan los zip con "data descriptor", como los de Google
// Sheets) y verifica el CRC-32 de cada entrada.

export class ErrorZip extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'ErrorZip'
  }
}

export interface EntradaZip {
  nombre: string
  datos: Uint8Array
}

const TABLA_CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(d: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < d.length; i++) c = TABLA_CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

async function inflarNativo(comprimido: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new ErrorZip('el navegador no tiene DecompressionStream')
  const flujo = new Blob([comprimido as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(flujo).arrayBuffer())
}

/** Lee todas las entradas del zip y verifica tamaño y CRC de cada una. */
export async function leerZip(bytes: Uint8Array): Promise<EntradaZip[]> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (o: number) => v.getUint16(o, true)
  const u32 = (o: number) => v.getUint32(o, true)
  if (bytes.length < 22) throw new ErrorZip(`archivo demasiado chico (${bytes.length} bytes)`)

  // Fin del directorio central (puede haber un comentario de hasta 64 KB).
  let fin = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (u32(i) === 0x06054b50) {
      fin = i
      break
    }
  }
  if (fin < 0) throw new ErrorZip('no se encontró el final del directorio central (¿archivo incompleto?)')
  const cantidad = u16(fin + 10)
  let o = u32(fin + 16)
  if (cantidad === 0xffff || o === 0xffffffff) throw new ErrorZip('zip64 no soportado')

  const entradas: EntradaZip[] = []
  for (let i = 0; i < cantidad; i++) {
    if (o + 46 > bytes.length || u32(o) !== 0x02014b50) throw new ErrorZip(`entrada ${i + 1}: directorio central dañado`)
    const flag = u16(o + 8)
    const metodo = u16(o + 10)
    const crc = u32(o + 16)
    const tamComp = u32(o + 20)
    const tam = u32(o + 24)
    const lNombre = u16(o + 28)
    const lExtra = u16(o + 30)
    const lComent = u16(o + 32)
    const local = u32(o + 42)
    const nombre = new TextDecoder().decode(bytes.subarray(o + 46, o + 46 + lNombre))
    o += 46 + lNombre + lExtra + lComent
    if (flag & 1) throw new ErrorZip(`${nombre}: está cifrado`)
    if (local + 30 > bytes.length || u32(local) !== 0x04034b50) throw new ErrorZip(`${nombre}: no se encontró su encabezado local`)
    const inicio = local + 30 + u16(local + 26) + u16(local + 28)
    if (inicio + tamComp > bytes.length) throw new ErrorZip(`${nombre}: los datos superan el final del archivo`)
    const comprimido = bytes.subarray(inicio, inicio + tamComp)
    let datos: Uint8Array
    if (metodo === 0) datos = comprimido.slice()
    else if (metodo === 8) {
      try {
        datos = await inflarNativo(comprimido)
      } catch (e) {
        if (e instanceof ErrorZip) throw e
        throw new ErrorZip(`${nombre}: no se pudo descomprimir (${e instanceof Error ? e.message : String(e)})`)
      }
    } else throw new ErrorZip(`${nombre}: método de compresión ${metodo} no soportado`)
    if (datos.length !== tam) throw new ErrorZip(`${nombre}: tamaño ${datos.length}, se esperaba ${tam}`)
    if (crc32(datos) !== crc) throw new ErrorZip(`${nombre}: el CRC no coincide (contenido dañado)`)
    entradas.push({ nombre, datos })
  }
  return entradas
}

/** Arma un zip sin compresión ("stored"), sin data descriptors. */
export function armarZipSinCompresion(entradas: EntradaZip[]): Uint8Array {
  const enc = new TextEncoder()
  const partes: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const e of entradas) {
    const nombre = enc.encode(e.nombre)
    const crc = crc32(e.datos)
    const lh = new Uint8Array(30 + nombre.length)
    const l = new DataView(lh.buffer)
    l.setUint32(0, 0x04034b50, true)
    l.setUint16(4, 20, true)
    l.setUint16(6, 0x0800, true) // nombres en UTF-8
    l.setUint16(8, 0, true) // sin compresión
    l.setUint16(12, 0x21, true) // fecha 01/01/1980
    l.setUint32(14, crc, true)
    l.setUint32(18, e.datos.length, true)
    l.setUint32(22, e.datos.length, true)
    l.setUint16(26, nombre.length, true)
    lh.set(nombre, 30)
    const ch = new Uint8Array(46 + nombre.length)
    const c = new DataView(ch.buffer)
    c.setUint32(0, 0x02014b50, true)
    c.setUint16(4, 20, true)
    c.setUint16(6, 20, true)
    c.setUint16(8, 0x0800, true)
    c.setUint16(14, 0x21, true)
    c.setUint32(16, crc, true)
    c.setUint32(20, e.datos.length, true)
    c.setUint32(24, e.datos.length, true)
    c.setUint16(28, nombre.length, true)
    c.setUint32(42, offset, true)
    ch.set(nombre, 46)
    partes.push(lh, e.datos)
    central.push(ch)
    offset += lh.length + e.datos.length
  }
  const tamCentral = central.reduce((s, x) => s + x.length, 0)
  const eocd = new Uint8Array(22)
  const f = new DataView(eocd.buffer)
  f.setUint32(0, 0x06054b50, true)
  f.setUint16(8, entradas.length, true)
  f.setUint16(10, entradas.length, true)
  f.setUint32(12, tamCentral, true)
  f.setUint32(16, offset, true)
  const total = new Uint8Array(offset + tamCentral + 22)
  let p = 0
  for (const x of [...partes, ...central, eocd]) {
    total.set(x, p)
    p += x.length
  }
  return total
}
