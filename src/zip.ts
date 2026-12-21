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

const FIN = 0x06054b50

/**
 * Posiciones de todas las marcas de "fin de directorio central" del archivo,
 * de la última a la primera. Normalmente hay una sola; si una app sobrescribió
 * el archivo sin acortarlo, al final quedan restos de la versión anterior con
 * su propia marca (y su índice viejo).
 */
export function buscarFines(bytes: Uint8Array): number[] {
  const fines: number[] = []
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) fines.push(i)
  }
  return fines
}

/** Entrada del índice (directorio central), sin su contenido. */
export interface EntradaIndice {
  nombre: string
  flag: number
  metodo: number
  crc: number
  tamComp: number
  tam: number
  /** Posición del encabezado local. */
  local: number
}

function vista(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { u16: (o: number) => v.getUint16(o, true), u32: (o: number) => v.getUint32(o, true) }
}

/** Lee el índice al que apunta la marca de fin en la posición `fin`. */
export function leerIndice(bytes: Uint8Array, fin: number): EntradaIndice[] {
  const { u16, u32 } = vista(bytes)
  if (u32(fin) !== FIN) throw new ErrorZip(`no hay marca de fin en ${fin}`)
  const cantidad = u16(fin + 10)
  let o = u32(fin + 16)
  if (cantidad === 0xffff || o === 0xffffffff) throw new ErrorZip('zip64 no soportado')
  const entradas: EntradaIndice[] = []
  for (let i = 0; i < cantidad; i++) {
    if (o + 46 > bytes.length || u32(o) !== 0x02014b50) throw new ErrorZip(`entrada ${i + 1}: directorio central dañado`)
    const lNombre = u16(o + 28)
    entradas.push({
      nombre: new TextDecoder().decode(bytes.subarray(o + 46, o + 46 + lNombre)),
      flag: u16(o + 8),
      metodo: u16(o + 10),
      crc: u32(o + 16),
      tamComp: u32(o + 20),
      tam: u32(o + 24),
      local: u32(o + 42),
    })
    o += 46 + lNombre + u16(o + 30) + u16(o + 32)
  }
  return entradas
}

/** Posición donde empiezan los datos comprimidos de la entrada. */
function inicioDatos(bytes: Uint8Array, e: EntradaIndice): number {
  const { u16, u32 } = vista(bytes)
  if (e.flag & 1) throw new ErrorZip(`${e.nombre}: está cifrado`)
  if (e.local + 30 > bytes.length || u32(e.local) !== 0x04034b50) throw new ErrorZip(`${e.nombre}: no se encontró su encabezado local`)
  const inicio = e.local + 30 + u16(e.local + 26) + u16(e.local + 28)
  if (inicio + e.tamComp > bytes.length) throw new ErrorZip(`${e.nombre}: los datos superan el final del archivo`)
  return inicio
}

/** Descomprime una entrada y verifica su tamaño y su CRC. */
async function extraer(bytes: Uint8Array, e: EntradaIndice): Promise<Uint8Array> {
  const inicio = inicioDatos(bytes, e)
  const comprimido = bytes.subarray(inicio, inicio + e.tamComp)
  let datos: Uint8Array
  if (e.metodo === 0) datos = comprimido.slice()
  else if (e.metodo === 8) {
    try {
      datos = await inflarNativo(comprimido)
    } catch (err) {
      if (err instanceof ErrorZip) throw err
      throw new ErrorZip(`${e.nombre}: no se pudo descomprimir (${err instanceof Error ? err.message : String(err)})`)
    }
  } else throw new ErrorZip(`${e.nombre}: método de compresión ${e.metodo} no soportado`)
  if (datos.length !== e.tam) throw new ErrorZip(`${e.nombre}: tamaño ${datos.length}, se esperaba ${e.tam}`)
  if (crc32(datos) !== e.crc) throw new ErrorZip(`${e.nombre}: el CRC no coincide (contenido dañado)`)
  return datos
}

export interface ZipLeido {
  entradas: EntradaZip[]
  /** Posición de la marca de fin usada. */
  fin: number
  /** Bytes que sobran después del zip leído (restos de una versión anterior). */
  sobrantes: number
}

/**
 * Lee todas las entradas del zip y verifica tamaño y CRC de cada una.
 * Prueba las marcas de fin de la última a la primera y usa la primera cuyo
 * índice se lee entero: así lee un archivo con restos de una versión
 * anterior al final. Si ninguna sirve, el error es el de la última marca.
 */
export async function leerZipConInfo(bytes: Uint8Array): Promise<ZipLeido> {
  if (bytes.length < 22) throw new ErrorZip(`archivo demasiado chico (${bytes.length} bytes)`)
  const fines = buscarFines(bytes)
  if (!fines.length) throw new ErrorZip('no se encontró el final del directorio central (¿archivo incompleto?)')
  let primerError: unknown
  for (const fin of fines) {
    try {
      const indice = leerIndice(bytes, fin)
      const entradas: EntradaZip[] = []
      for (const e of indice) entradas.push({ nombre: e.nombre, datos: await extraer(bytes, e) })
      const { u16 } = vista(bytes)
      return { entradas, fin, sobrantes: Math.max(0, bytes.length - (fin + 22 + u16(fin + 20))) }
    } catch (e) {
      primerError ??= e
    }
  }
  throw primerError
}

export async function leerZip(bytes: Uint8Array): Promise<EntradaZip[]> {
  return (await leerZipConInfo(bytes)).entradas
}

const n = (x: number) => x.toLocaleString('es-AR')

/**
 * Descripción de la estructura del zip para el diagnóstico, SIN contenido
 * de la planilla: marcas de fin, bytes sobrantes y, por entrada (nombres
 * internos del formato, como xl/worksheets/sheet1.xml), compresión, tamaños,
 * posición y resultado.
 */
export async function analizarZip(bytes: Uint8Array): Promise<string> {
  const l: string[] = []
  const fines = buscarFines(bytes)
  if (!fines.length) return 'No se encontró ninguna marca de fin de zip (¿archivo incompleto?).'
  const asc = [...fines].reverse()
  l.push(`Marcas de fin de zip: ${asc.length} (en ${asc.map(n).join(', ')}).`)
  let usada: number | null = null
  for (const fin of fines) {
    const lineas: string[] = []
    let ok = true
    let indice: EntradaIndice[]
    try {
      indice = leerIndice(bytes, fin)
    } catch (e) {
      l.push(`Índice de la marca en ${n(fin)}: no se puede leer (${e instanceof Error ? e.message : String(e)}).`)
      continue
    }
    for (const [i, e] of indice.entries()) {
      const metodo = e.metodo === 0 ? 'guardada' : e.metodo === 8 ? 'deflate' : `método ${e.metodo}`
      const desc = e.flag & 8 ? 'sí' : 'no'
      let res = 'OK'
      try {
        await extraer(bytes, e)
      } catch (err) {
        res = `FALLA: ${err instanceof Error ? err.message : String(err)}`
        if (ok) res += '  ← primera que falla'
        ok = false
      }
      const entra = e.local + 30 + e.tamComp <= bytes.length ? 'sí' : 'no'
      lineas.push(
        `  ${i + 1}. ${e.nombre} — ${metodo}, descriptor ${desc}, comprimido ${n(e.tamComp)}, sin comprimir ${n(e.tam)}, posición ${n(e.local)}, entra en el archivo: ${entra} — ${res}`,
      )
    }
    l.push(`Índice de la marca en ${n(fin)}: ${indice.length} entradas${ok ? ', todas correctas' : ''}.`, ...lineas)
    if (ok) {
      usada = fin
      break
    }
  }
  if (usada !== null) {
    const { u16 } = vista(bytes)
    const sobran = bytes.length - (usada + 22 + u16(usada + 20))
    l.push(`Se puede leer con la marca en ${n(usada)}.${sobran > 0 ? ` Sobran ${n(sobran)} bytes al final (restos de una versión anterior).` : ''}`)
  } else l.push('Ninguna marca de fin lleva a un zip correcto.')
  return l.join('\n')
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
