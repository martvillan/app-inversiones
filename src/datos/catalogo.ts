// Catálogo, sectores y relleno editables (etapa 4): países, sectores,
// validación de un papel, «Pegar varios» y los archivos que cambian.
// Funciones puras (sin DOM).
import { RELLENO } from '../relleno'
import { codigoPais, NOMBRES, normalizarPais } from '../paises'
import { escribirCSV, numeroCSV } from './csv'
import { leerNumeroForm, numeroForm } from './movimientos'
import { COLUMNAS, type LecturaTablas, type NombreArchivo } from './tablas'

/** Sin tildes ni mayúsculas, espacios simples: «Tecnología» = «tecnologia». */
export const claveTexto = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

// ---------- países ----------

export interface PaisLista {
  codigo: string
  /** Nombre en inglés: el que se guarda. */
  ingles: string
  /** Todos los nombres aceptados (inglés, español y abreviaturas). */
  nombres: string[]
}

/** Lista completa: el primer nombre sin abreviar de cada país es el inglés. */
export const PAISES: readonly PaisLista[] = Object.entries(NOMBRES)
  .map(([codigo, n]) => {
    const nombres = n.split('|')
    return { codigo, ingles: nombres.find((x) => !x.includes('.')) ?? nombres[0], nombres }
  })
  .sort((a, b) => a.ingles.localeCompare(b.ingles))
const PAIS_POR_CODIGO = new Map(PAISES.map((p) => [p.codigo, p]))

/** El país en inglés, como se guarda; null si no se reconoce. */
export function paisEnIngles(s: string): string | null {
  const c = codigoPais(s)
  return c ? PAIS_POR_CODIGO.get(c)!.ingles : null
}

/**
 * Países para elegir: con búsqueda, los que tienen un nombre que empieza
 * con lo escrito (o lo contiene, después); sin búsqueda, los ya usados
 * primero y después todos. `coincide`: el nombre que coincidió, si no es el inglés.
 */
export function buscarPaises(q: string, usados: readonly string[]): { pais: PaisLista; coincide: string | null; usado: boolean }[] {
  const usadosCod = new Set(usados.map((u) => codigoPais(u)).filter(Boolean) as string[])
  const k = normalizarPais(q)
  if (!k) {
    const primero = PAISES.filter((p) => usadosCod.has(p.codigo))
    return [...primero, ...PAISES.filter((p) => !usadosCod.has(p.codigo))].map((pais) => ({ pais, coincide: null, usado: usadosCod.has(pais.codigo) }))
  }
  const r: { pais: PaisLista; coincide: string | null; usado: boolean; orden: number }[] = []
  for (const pais of PAISES) {
    let mejor: { n: string; orden: number } | null = null
    for (const n of pais.nombres) {
      const kn = normalizarPais(n)
      const orden = kn === k ? 0 : kn.startsWith(k) ? 1 : kn.split(' ').some((w) => w.startsWith(k)) ? 2 : kn.includes(k) ? 3 : -1
      if (orden >= 0 && (!mejor || orden < mejor.orden)) mejor = { n, orden }
    }
    if (mejor) r.push({ pais, coincide: mejor.n === pais.ingles ? null : mejor.n, usado: usadosCod.has(pais.codigo), orden: mejor.orden * 2 + (usadosCod.has(pais.codigo) ? 0 : 1) })
  }
  return r.sort((a, b) => a.orden - b.orden || a.pais.ingles.localeCompare(b.pais.ingles)).map(({ orden: _, ...x }) => x)
}

// ---------- sectores ----------

export interface Sector {
  nombre: string
  papeles: number
}

/** Sectores del catálogo (mayúsculas y tildes no cuentan), con cantidad de papeles; el nombre, el más usado. */
export function sectores(l: LecturaTablas): Sector[] {
  const porClave = new Map<string, Map<string, number>>()
  for (const f of l.crudas['catalogo.csv'] ?? []) {
    const s = f[2]?.trim()
    if (!s) continue
    const k = claveTexto(s)
    if (!porClave.has(k)) porClave.set(k, new Map())
    const m = porClave.get(k)!
    m.set(s, (m.get(s) ?? 0) + 1)
  }
  return [...porClave.values()]
    .map((m) => ({ nombre: [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0], papeles: [...m.values()].reduce((a, b) => a + b, 0) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
}

/** El sector como ya existe (misma escritura), o el escrito si es nuevo. */
export function sectorExistente(s: string, lista: readonly Sector[]): { nombre: string; nuevo: boolean } {
  const e = lista.find((x) => claveTexto(x.nombre) === claveTexto(s))
  return e ? { nombre: e.nombre, nuevo: false } : { nombre: s.trim().replace(/\s+/g, ' '), nuevo: true }
}

// ---------- papel ----------

export interface BorradorPapel {
  ticker: string
  empresa: string
  sector: string
  pais: string
  ratio: string
}
export type CampoPapel = keyof BorradorPapel | 'general'
export interface MensajePapel {
  campo: CampoPapel
  tipo: 'error' | 'aviso'
  texto: string
}

const TICKER = /^[A-Z0-9][A-Z0-9.-]{0,11}$/
export const tickerValido = (t: string) => TICKER.test(t)

/** Ratio escrito como «10», «10:1» o «10,5». */
export function leerRatio(s: string): number | null {
  const x = s.trim().replace(/\s*:\s*1$/, '')
  const n = leerNumeroForm(x)
  return n === null ? null : n
}

/** Tickers del catálogo (en mayúsculas) con la fila de cada uno. */
const filasCatalogo = (l: LecturaTablas) => (l.crudas['catalogo.csv'] ?? []).map((f) => f[0]?.trim().toUpperCase() ?? '')

/** Papel con movimientos (en cualquier fila de movimientos.csv, también las que tienen errores). */
export const conMovimientos = (l: LecturaTablas, ticker: string) => l.tablas.movimientos.some((m) => m.ticker === ticker)

export interface PapelValidado {
  ticker: string
  empresa: string
  sector: string
  pais: string
  ratio: number
}

/**
 * Valida un papel nuevo (`original` vacío) o editado. Devuelve los valores
 * a guardar si no hay errores: país en inglés y sector con la escritura que
 * ya tiene en el catálogo.
 */
export function validarPapel(b: BorradorPapel, l: LecturaTablas, original: string | null, completo: boolean): { mensajes: MensajePapel[]; papel: PapelValidado | null } {
  const mensajes: MensajePapel[] = []
  const error = (campo: CampoPapel, texto: string) => mensajes.push({ campo, tipo: 'error', texto })
  const aviso = (campo: CampoPapel, texto: string) => mensajes.push({ campo, tipo: 'aviso', texto })
  const ticker = b.ticker.trim().toUpperCase()
  if (!ticker) completo && error('ticker', 'Falta el ticker.')
  else if (!tickerValido(ticker)) error('ticker', 'Solo letras, números, punto o guion (hasta 12).')
  else if (ticker !== original && filasCatalogo(l).includes(ticker)) error('ticker', `${ticker} ya está en el catálogo.`)
  else if (original && ticker !== original && conMovimientos(l, original)) error('ticker', `${original} tiene movimientos: el ticker no se cambia.`)
  const empresa = b.empresa.trim().replace(/\s+/g, ' ')
  if (!empresa && completo) error('empresa', 'Falta la empresa.')
  const lista = sectores(l)
  const sector = b.sector.trim() ? sectorExistente(b.sector, lista) : null
  if (!sector && completo) error('sector', 'Falta el sector.')
  else if (sector?.nuevo) aviso('sector', `Sector nuevo: ${sector.nombre}.`)
  const pais = b.pais.trim() ? paisEnIngles(b.pais) : null
  if (!b.pais.trim()) completo && error('pais', 'Falta el país.')
  else if (!pais) error('pais', `«${b.pais.trim()}» no es un país de la lista.`)
  const ratio = leerRatio(b.ratio)
  if (ratio === null) completo && error('ratio', 'Falta el ratio.')
  else if (Number.isNaN(ratio)) error('ratio', `No es un ratio: «${b.ratio.trim()}» (por ejemplo, 10 o 10:1).`)
  else if (ratio <= 0) error('ratio', 'Tiene que ser mayor que cero.')
  const ok = !mensajes.some((m) => m.tipo === 'error') && ticker && empresa && sector && pais && ratio
  return { mensajes, papel: ok ? { ticker, empresa, sector: sector!.nombre, pais: pais!, ratio: ratio! } : null }
}

export const filaPapel = (p: PapelValidado) => [p.ticker, p.empresa, p.sector, p.pais, numeroCSV(p.ratio)]

/** Borrador para el formulario a partir de la fila del catálogo. */
export function borradorDe(l: LecturaTablas, ticker: string): BorradorPapel | null {
  const f = (l.crudas['catalogo.csv'] ?? []).find((x) => x[0]?.trim().toUpperCase() === ticker)
  if (!f) return null
  const r = leerRatio(f[4] ?? '')
  return { ticker, empresa: f[1] ?? '', sector: f[2] ?? '', pais: f[3] ?? '', ratio: r !== null && !Number.isNaN(r) ? numeroForm(r) : (f[4] ?? '') }
}

const textoCatalogo = (filas: string[][]) => escribirCSV(COLUMNAS['catalogo.csv'], filas)
const copiaFilas = (l: LecturaTablas, n: NombreArchivo) => (l.crudas[n] ?? []).map((f) => [...f])

/** catalogo.csv con un papel agregado (al final), cambiado (en su lugar) o borrado. Las demás filas, como se leyeron. */
export function catalogoTras(l: LecturaTablas, cambio: { papel?: PapelValidado; original?: string | null; borrar?: string }): string {
  const filas = copiaFilas(l, 'catalogo.csv')
  const tickers = filas.map((f) => f[0]?.trim().toUpperCase())
  if (cambio.borrar) {
    const i = tickers.indexOf(cambio.borrar)
    if (i < 0) throw new Error(`${cambio.borrar} ya no está en el catálogo.`)
    filas.splice(i, 1)
  } else if (cambio.papel) {
    const i = cambio.original ? tickers.indexOf(cambio.original) : -1
    if (cambio.original && i < 0) throw new Error(`${cambio.original} ya no está en el catálogo.`)
    if (i >= 0) filas[i] = filaPapel(cambio.papel)
    else filas.push(filaPapel(cambio.papel))
  }
  return textoCatalogo(filas)
}

/** Renombrar un sector (o unirlo a otro existente): todos sus papeles en un solo guardado. */
export function renombrarSector(l: LecturaTablas, viejo: string, nuevo: string): { texto: string; papeles: number; unir: Sector | null; nombre: string } {
  const lista = sectores(l)
  const nombre = nuevo.trim().replace(/\s+/g, ' ')
  const destino = lista.find((s) => claveTexto(s.nombre) === claveTexto(nombre) && claveTexto(s.nombre) !== claveTexto(viejo)) ?? null
  const final = destino ? destino.nombre : nombre
  const filas = copiaFilas(l, 'catalogo.csv')
  let papeles = 0
  for (const f of filas)
    if (f[2] && claveTexto(f[2]) === claveTexto(viejo)) {
      f[2] = final
      papeles++
    }
  // Los del sector destino quedan con la misma escritura.
  if (destino) for (const f of filas) if (f[2] && claveTexto(f[2]) === claveTexto(final)) f[2] = final
  return { texto: textoCatalogo(filas), papeles, unir: destino, nombre: final }
}

// ---------- pegar varios ----------

export interface FilaPegada {
  linea: number
  campos: string[]
  papel: PapelValidado | null
  errores: string[]
  avisos: string[]
}

/** Separa una línea pegada: tabulación (Excel, Hojas de cálculo), «;» o, si tiene justo 4, comas. */
function separar(linea: string): string[] {
  if (linea.includes('\t')) return linea.split('\t')
  if (linea.includes(';')) return linea.split(';')
  const c = linea.split(',')
  return c.length === 5 ? c : [linea]
}

/** «Pegar varios»: Ticker, Empresa, Sector, País, Ratio por línea. Un país no reconocido es error; un sector nuevo, aviso. */
export function pegarPapeles(texto: string, l: LecturaTablas): FilaPegada[] {
  const existentes = new Set(filasCatalogo(l))
  const lista = sectores(l)
  const vistos = new Map<string, number>()
  const r: FilaPegada[] = []
  texto.split(/\r?\n/).forEach((linea, i) => {
    if (!linea.trim()) return
    const campos = separar(linea).map((c) => c.trim().replace(/^"(.*)"$/, '$1'))
    if (!r.length && claveTexto(campos[0]) === 'ticker') return // encabezado
    const errores: string[] = []
    const avisos: string[] = []
    if (campos.length < 5) errores.push('Faltan columnas: Ticker, Empresa, Sector, País, Ratio.')
    const [t = '', empresa = '', sector = '', pais = '', ratioTxt = ''] = campos
    const ticker = t.toUpperCase()
    if (!ticker) errores.push('Falta el ticker.')
    else if (!tickerValido(ticker)) errores.push(`Ticker no válido: «${t}».`)
    else if (existentes.has(ticker)) errores.push(`${ticker} ya está en el catálogo.`)
    else if (vistos.has(ticker)) errores.push(`${ticker} está repetido (línea ${vistos.get(ticker)}).`)
    if (ticker) vistos.set(ticker, i + 1)
    if (campos.length >= 5) {
      if (!empresa) errores.push('Falta la empresa.')
      if (!sector) errores.push('Falta el sector.')
      const p = pais ? paisEnIngles(pais) : null
      if (!pais) errores.push('Falta el país.')
      else if (!p) errores.push(`País no reconocido: «${pais}».`)
      const ratio = leerRatio(ratioTxt)
      if (ratio === null || Number.isNaN(ratio) || ratio <= 0) errores.push(`Ratio no válido: «${ratioTxt}».`)
      const s = sector ? sectorExistente(sector, lista) : null
      if (s?.nuevo) {
        avisos.push(`Sector nuevo: ${s.nombre}.`)
        // Los siguientes con el mismo sector nuevo usan la misma escritura.
        lista.push({ nombre: s.nombre, papeles: 0 })
      }
      if (!errores.length) r.push({ linea: i + 1, campos, papel: { ticker, empresa: empresa.replace(/\s+/g, ' '), sector: s!.nombre, pais: p!, ratio: ratio! }, errores, avisos })
      else r.push({ linea: i + 1, campos, papel: null, errores, avisos })
    } else r.push({ linea: i + 1, campos, papel: null, errores, avisos })
  })
  return r
}

/** catalogo.csv con los papeles pegados sin errores, al final. */
export function catalogoConPegados(l: LecturaTablas, filas: readonly FilaPegada[]): string {
  return textoCatalogo([...copiaFilas(l, 'catalogo.csv'), ...filas.filter((f) => f.papel).map((f) => filaPapel(f.papel!))])
}

// ---------- relleno ----------

/** La lista de relleno que se edita: la de relleno.csv o, si falta o está vacío, la fija. */
export function rellenoBase(l: LecturaTablas): { tickers: string[]; fija: boolean } {
  const archivo = l.tablas.relleno
  return archivo.length ? { tickers: [...archivo], fija: false } : { tickers: [...RELLENO], fija: true }
}

export const textoRelleno = (tickers: readonly string[]) => escribirCSV(COLUMNAS['relleno.csv'], tickers.map((t) => [t]))

/** Tickers pegados (separados por espacios, comas, «;» o líneas): los nuevos y los que no se agregan, con el motivo. */
export function pegarRelleno(texto: string, actuales: readonly string[], propios: readonly string[]): { nuevos: string[]; errores: string[]; avisos: string[] } {
  const ya = new Set(actuales)
  const mios = new Set(propios)
  const nuevos: string[] = []
  const errores: string[] = []
  const avisos: string[] = []
  for (const t of texto.split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean)) {
    if (!tickerValido(t)) errores.push(`Ticker no válido: «${t}».`)
    else if (ya.has(t) || nuevos.includes(t)) avisos.push(`${t} ya está en el relleno.`)
    else {
      if (mios.has(t)) avisos.push(`${t} es un papel de tu cartera: no se usa como relleno mientras tengas movimientos.`)
      nuevos.push(t)
    }
  }
  return { nuevos, errores, avisos }
}
