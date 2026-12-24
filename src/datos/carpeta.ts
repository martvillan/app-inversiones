// Carpeta de datos de la app (File System Access API, con permiso de
// escritura). La app escribe SOLO sus archivos (ARCHIVOS) y sus copias en
// respaldo/. De los demás archivos de la carpeta no lee ni toca nada.
import * as db from '../db'
import { ARCHIVOS, type NombreArchivo } from './tablas'

const CLAVE_CARPETA = 'carpeta-handle'
const CLAVE_COPIA = 'carpeta-copia'
export const SUBCARPETA = 'respaldo'
export const COPIAS_POR_ARCHIVO = 10

/** Un archivo como se leyó: bytes exactos, fecha de modificación y tamaño. */
export interface MetaArchivo {
  modificado: number
  tamano: number
  bytes: Uint8Array
}

/** Última lectura de la carpeta (se guarda en el teléfono). */
export interface CopiaCarpeta {
  carpeta: string
  leidoEn: number
  archivos: Partial<Record<NombreArchivo, MetaArchivo>>
}

export type EstadoPermiso = 'concedido' | 'hay-que-pedir' | 'denegado'

export const soportaCarpeta = (): boolean => typeof window.showDirectoryPicker === 'function'

/** null si se canceló. Debe llamarse desde un toque (sin esperas antes). */
export async function elegirCarpeta(): Promise<FileSystemDirectoryHandle | null> {
  if (!window.showDirectoryPicker) throw new Error('Este navegador no permite elegir carpetas.')
  try {
    const dir = await window.showDirectoryPicker({ id: 'datos', mode: 'readwrite' })
    await db.guardar(CLAVE_CARPETA, dir)
    await db.borrar(CLAVE_COPIA)
    return dir
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null
    throw e
  }
}

export const carpetaGuardada = () => db.leer<FileSystemDirectoryHandle>(CLAVE_CARPETA)

/** Nombre de la «carpeta» de una lectura sin carpeta (navegador sin escritura: archivos elegidos). */
export const ARCHIVOS_ELEGIDOS = 'Archivos elegidos'

/**
 * Navegador sin escritura: lee los archivos de la app que se eligieron (solo
 * lectura) y guarda la lectura en el teléfono, como la de una carpeta. Los
 * archivos que no son de la app se ignoran. null si no se eligió ninguno.
 */
export async function leerArchivosElegidos(files: readonly File[], ahora = Date.now()): Promise<CopiaCarpeta | null> {
  const archivos: CopiaCarpeta['archivos'] = {}
  for (const f of files) {
    const n = ARCHIVOS.find((a) => a === f.name.trim().toLowerCase())
    if (n) archivos[n] = { modificado: f.lastModified, tamano: f.size, bytes: await bytesDe(f) }
  }
  if (!Object.keys(archivos).length) return null
  const copia: CopiaCarpeta = { carpeta: ARCHIVOS_ELEGIDOS, leidoEn: ahora, archivos }
  await db.guardar(CLAVE_COPIA, copia)
  return copia
}
export const copiaGuardada = () => db.leer<CopiaCarpeta>(CLAVE_COPIA)

const estado = (p: PermissionState): EstadoPermiso => (p === 'granted' ? 'concedido' : p === 'prompt' ? 'hay-que-pedir' : 'denegado')

export async function estadoPermiso(dir: FileSystemDirectoryHandle): Promise<EstadoPermiso> {
  if (!dir.queryPermission) return 'concedido'
  return estado(await dir.queryPermission({ mode: 'readwrite' }))
}

/**
 * Un solo pedido, para la carpeta entera: cubre los 4 archivos y respaldo/.
 * Debe llamarse desde un toque («Permitir acceso»).
 */
export async function pedirPermiso(dir: FileSystemDirectoryHandle): Promise<EstadoPermiso> {
  if (!dir.requestPermission) return 'concedido'
  return estado(await dir.requestPermission({ mode: 'readwrite' }))
}

const noExiste = (e: unknown) => e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')

async function archivo(dir: FileSystemDirectoryHandle, nombre: string): Promise<File | null> {
  try {
    return await (await dir.getFileHandle(nombre)).getFile()
  } catch (e) {
    if (noExiste(e)) return null
    throw e
  }
}

const bytesDe = async (f: File) => new Uint8Array(await f.arrayBuffer())

/**
 * Lee los archivos de la app. Los que no cambiaron (misma fecha y tamaño que
 * en la lectura anterior) se toman de la copia guardada; los demás se
 * releen. La lectura queda guardada en el teléfono.
 */
export async function leerCarpeta(dir: FileSystemDirectoryHandle, anterior?: CopiaCarpeta, ahora = Date.now()): Promise<CopiaCarpeta> {
  const archivos: CopiaCarpeta['archivos'] = {}
  for (const n of ARCHIVOS) {
    const f = await archivo(dir, n)
    if (!f) continue
    const previo = anterior?.carpeta === dir.name ? anterior.archivos[n] : undefined
    archivos[n] = previo && previo.modificado === f.lastModified && previo.tamano === f.size ? previo : { modificado: f.lastModified, tamano: f.size, bytes: await bytesDe(f) }
  }
  const copia: CopiaCarpeta = { carpeta: dir.name, leidoEn: ahora, archivos }
  await db.guardar(CLAVE_COPIA, copia)
  return copia
}

/**
 * Archivos de la app que cambiaron en la carpeta desde esa lectura (fecha o
 * tamaño, o aparecieron o se borraron). Para no empezar un guardado de varios
 * archivos que se cortaría a la mitad.
 */
export async function cambiados(dir: FileSystemDirectoryHandle, c: CopiaCarpeta): Promise<NombreArchivo[]> {
  const r: NombreArchivo[] = []
  for (const n of ARCHIVOS) {
    const f = await archivo(dir, n)
    const m = c.archivos[n]
    if (!f !== !m || (f && m && (f.lastModified !== m.modificado || f.size !== m.tamano))) r.push(n)
  }
  return r
}

const iguales = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i])

/** El archivo cambió en la carpeta desde la última lectura (por ejemplo, llegó por Syncthing). */
export class ErrorCambioExterno extends Error {
  constructor(readonly archivo: NombreArchivo) {
    super(`${archivo} cambió en otro lado desde la última lectura: no se escribió nada.`)
    this.name = 'ErrorCambioExterno'
  }
}

/** La verificación después de escribir falló (con lo que se hizo para volver atrás). */
export class ErrorVerificacion extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'ErrorVerificacion'
  }
}

const dos = (n: number) => String(n).padStart(2, '0')
/** aaaammdd-hhmmss, hora local. */
export const sello = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`
}

export interface CopiaRespaldo {
  archivo: NombreArchivo
  /** Nombre dentro de respaldo/. */
  nombre: string
  /** Momento de la copia (del nombre). */
  momento: number
  /** Para ordenar copias del mismo segundo. */
  orden: string
}

const PATRON = /^(movimientos|catalogo|relleno|ajustes)-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)(?:-(\d+))?\.csv$/

export function datosCopia(nombre: string): CopiaRespaldo | null {
  const m = PATRON.exec(nombre)
  if (!m) return null
  const [, base, a, me, d, h, mi, s, n] = m
  return {
    archivo: `${base}.csv` as NombreArchivo,
    nombre,
    momento: new Date(+a, +me - 1, +d, +h, +mi, +s).getTime(),
    orden: `${a}${me}${d}${h}${mi}${s}-${(n ?? '1').padStart(4, '0')}`,
  }
}

/** Copias de respaldo, de la más nueva a la más vieja. Solo las de la app. */
export async function listarRespaldo(dir: FileSystemDirectoryHandle): Promise<CopiaRespaldo[]> {
  let sub: FileSystemDirectoryHandle
  try {
    sub = await dir.getDirectoryHandle(SUBCARPETA)
  } catch (e) {
    if (noExiste(e)) return []
    throw e
  }
  const r: CopiaRespaldo[] = []
  for await (const [nombre, h] of sub.entries()) {
    const c = h.kind === 'file' ? datosCopia(nombre) : null
    if (c) r.push(c)
  }
  return r.sort((a, b) => (a.orden < b.orden ? 1 : a.orden > b.orden ? -1 : 0))
}

export async function leerCopia(dir: FileSystemDirectoryHandle, nombre: string): Promise<Uint8Array> {
  return bytesDe(await (await (await dir.getDirectoryHandle(SUBCARPETA)).getFileHandle(nombre)).getFile())
}

async function escribir(dir: FileSystemDirectoryHandle, nombre: string, bytes: Uint8Array): Promise<void> {
  // createWritable() sin keepExistingData: el archivo queda con estos bytes solos.
  const w = await (await dir.getFileHandle(nombre, { create: true })).createWritable()
  await w.write(bytes as Uint8Array<ArrayBuffer>)
  await w.close()
}

/** Escribe y relee; null si quedó igual, o el problema. */
async function escribirYVerificar(dir: FileSystemDirectoryHandle, nombre: string, bytes: Uint8Array): Promise<string | null> {
  await escribir(dir, nombre, bytes)
  const f = await archivo(dir, nombre)
  if (!f) return 'el archivo no está después de escribirlo'
  const leidos = await bytesDe(f)
  if (iguales(leidos, bytes)) return null
  return `se escribieron ${bytes.length} bytes y se leyeron ${leidos.length}${leidos.length > bytes.length ? ' (quedaron restos de la versión anterior)' : ''}`
}

/** Copia en respaldo/ y deja las últimas COPIAS_POR_ARCHIVO de ese archivo. */
async function copiarARespaldo(dir: FileSystemDirectoryHandle, n: NombreArchivo, bytes: Uint8Array, ahora: number): Promise<string> {
  const sub = await dir.getDirectoryHandle(SUBCARPETA, { create: true })
  const base = `${n.replace(/\.csv$/, '')}-${sello(ahora)}`
  let nombre = `${base}.csv`
  for (let i = 2; await archivo(sub, nombre); i++) nombre = `${base}-${i}.csv`
  const problema = await escribirYVerificar(sub, nombre, bytes)
  if (problema) throw new ErrorVerificacion(`No se pudo hacer la copia de respaldo de ${n} (${problema}): no se escribió nada.`)
  const deEste = (await listarRespaldo(dir)).filter((c) => c.archivo === n)
  for (const c of deEste.slice(COPIAS_POR_ARCHIVO)) await sub.removeEntry(c.nombre)
  return nombre
}

/**
 * Guardado seguro de un archivo de la app:
 * 1. comprueba que no haya cambiado desde la última lectura (fecha, tamaño y
 *    contenido); si cambió, no escribe (ErrorCambioExterno);
 * 2. copia la versión actual en respaldo/ (últimas 10 de cada archivo);
 * 3. escribe sin conservar lo anterior, relee y compara byte por byte;
 * 4. si no coincide, vuelve a poner la versión anterior, la verifica y
 *    avisa con el error exacto (ErrorVerificacion).
 * Devuelve el archivo como quedó y el nombre de la copia (si la hubo).
 */
export async function guardarSeguro(
  dir: FileSystemDirectoryHandle,
  n: NombreArchivo,
  bytes: Uint8Array,
  anterior: MetaArchivo | undefined,
  ahora = Date.now(),
): Promise<{ meta: MetaArchivo; copia: string | null }> {
  const actual = await archivo(dir, n)
  let previos: Uint8Array | null = null
  if (actual) {
    previos = await bytesDe(actual)
    if (!anterior || anterior.modificado !== actual.lastModified || anterior.tamano !== actual.size || !iguales(anterior.bytes, previos)) throw new ErrorCambioExterno(n)
  } else if (anterior) throw new ErrorCambioExterno(n) // se borró en otro lado
  const copia = previos ? await copiarARespaldo(dir, n, previos, ahora) : null
  const problema = await escribirYVerificar(dir, n, bytes)
  if (problema) {
    let vuelta: string
    try {
      if (previos) {
        const p2 = await escribirYVerificar(dir, n, previos)
        vuelta = p2 ? `Tampoco se pudo volver a la versión anterior (${p2}): está en ${SUBCARPETA}/${copia}.` : `Se volvió a la versión anterior (copia en ${SUBCARPETA}/${copia}).`
      } else {
        await dir.removeEntry(n)
        vuelta = 'Se borró el archivo a medio escribir (no existía antes).'
      }
    } catch (e) {
      vuelta = `No se pudo volver atrás: ${e instanceof Error ? e.message : String(e)}.`
    }
    throw new ErrorVerificacion(`La verificación de ${n} falló: ${problema}. ${vuelta}`)
  }
  const f = (await archivo(dir, n))!
  return { meta: { modificado: f.lastModified, tamano: f.size, bytes }, copia }
}
