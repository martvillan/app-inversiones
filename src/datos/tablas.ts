// Tablas de la app (movimientos, catálogo, relleno, ajustes) ↔ archivos CSV
// ↔ DatosPlanilla, el mismo modelo que salía del Excel: así los cálculos no
// cambian. También la importación desde el Excel. Funciones puras (sin DOM).
import { esCambioDeRatio, revisarRatios } from '../calculo/ratios'
import { movimientosValidos } from '../modelo'
import { normalizar, type DatosPlanilla, type ErrorPlanilla, type FilaControl, type ItemCatalogo, type Movimiento } from '../planilla'
import { RELLENO } from '../relleno'
import { escribirCSV, fechaCSV, leerCSV, leerFecha, leerNumero, numeroCSV, type ProblemaControl } from './csv'

export const ARCHIVOS = ['movimientos.csv', 'catalogo.csv', 'relleno.csv', 'ajustes.csv'] as const
export type NombreArchivo = (typeof ARCHIVOS)[number]

export const COLUMNAS = {
  'movimientos.csv': ['id', 'fecha', 'operacion', 'ticker', 'cantidad', 'precio_ars', 'comision_ars', 'ccl', 'dividendo_usd', 'ratio_nuevo'],
  'catalogo.csv': ['ticker', 'empresa', 'sector', 'pais', 'ratio'],
  'relleno.csv': ['ticker'],
  'ajustes.csv': ['clave', 'valor'],
} as const satisfies Record<NombreArchivo, readonly string[]>

/** Comisión inicial: 0,5% × 1,6 (IVA y derechos), la de la planilla del usuario. */
export const COMISION_INICIAL = 0.8

export type OperacionApp = 'Compra' | 'Venta' | 'Dividendo' | 'Ratio'

export interface MovApp {
  id: string
  fecha: string // ISO
  operacion: OperacionApp
  ticker: string
  cantidad: number | null
  precio: number | null
  comision: number | null
  ccl: number | null
  dividendo: number | null
  /** Solo Ratio: ratio del CEDEAR después del cambio. */
  ratioNuevo: number | null
}

export interface PapelApp {
  ticker: string
  empresa: string
  sector: string
  pais: string
  ratio: number | null
}

export interface TablasApp {
  movimientos: MovApp[]
  catalogo: PapelApp[]
  relleno: string[]
  ajustes: { comisionPct: number }
}

// ---------- escribir ----------

export function textoArchivo(nombre: NombreArchivo, t: TablasApp): string {
  const cols = COLUMNAS[nombre]
  if (nombre === 'movimientos.csv')
    return escribirCSV(
      cols,
      t.movimientos.map((m) => [
        m.id,
        fechaCSV(m.fecha),
        m.operacion,
        m.ticker,
        numeroCSV(m.cantidad),
        numeroCSV(m.precio),
        numeroCSV(m.comision),
        numeroCSV(m.ccl),
        numeroCSV(m.dividendo),
        numeroCSV(m.ratioNuevo),
      ]),
    )
  if (nombre === 'catalogo.csv') return escribirCSV(cols, t.catalogo.map((p) => [p.ticker, p.empresa, p.sector, p.pais, numeroCSV(p.ratio)]))
  if (nombre === 'relleno.csv') return escribirCSV(cols, t.relleno.map((x) => [x]))
  return escribirCSV(cols, [['comision_pct', numeroCSV(t.ajustes.comisionPct)]])
}

// ---------- leer ----------

export interface LecturaTablas {
  tablas: TablasApp
  /** Lo mismo, como lo usan los cálculos y las pantallas. */
  datos: DatosPlanilla
  /** Problemas con la línea de control de cada archivo. */
  control: Partial<Record<NombreArchivo, ProblemaControl[]>>
  /**
   * Cada fila como se leyó (texto), en el orden de COLUMNAS: para volver a
   * escribir sin cambios las filas que no se tocan. La fila i de
   * movimientos.csv es tablas.movimientos[i] (y datos.movimientos[i]).
   */
  crudas: Partial<Record<NombreArchivo, string[][]>>
}

/**
 * Lee los 4 archivos (texto de cada uno; undefined si no existe) y valida
 * cada fila. Las filas con error se informan y no entran en los cálculos,
 * como en la planilla.
 */
export function leerTablas(textos: Partial<Record<NombreArchivo, string>>): LecturaTablas {
  const errores: ErrorPlanilla[] = []
  const control: LecturaTablas['control'] = {}
  const crudas: LecturaTablas['crudas'] = {}
  const leidos = Object.fromEntries(
    ARCHIVOS.map((n) => {
      const texto = textos[n]
      if (texto === undefined) {
        if (n !== 'ajustes.csv' && n !== 'relleno.csv') errores.push({ hoja: n, fila: 0, columna: '', mensaje: `Falta el archivo ${n} en la carpeta.` })
        return [n, null]
      }
      const csv = leerCSV(texto)
      if (csv.problemas.length) control[n] = csv.problemas
      // Columnas por nombre (en cualquier orden).
      const pos = new Map(csv.encabezado.map((c, i) => [normalizar(c), i]))
      const faltan = COLUMNAS[n].filter((c) => !pos.has(c))
      if (faltan.length) {
        errores.push({ hoja: n, fila: 1, columna: '', mensaje: `Faltan columnas en el encabezado: ${faltan.join(', ')}.` })
        return [n, null]
      }
      crudas[n] = csv.filas.map((f) => COLUMNAS[n].map((c) => (f.campos[pos.get(c)!] ?? '').trim()))
      return [n, csv.filas.map((f) => ({ linea: f.linea, v: (c: string) => (f.campos[pos.get(c)!] ?? '').trim() }))]
    }),
  ) as Record<NombreArchivo, { linea: number; v: (c: string) => string }[] | null>

  // --- Catálogo ---
  const catalogo: PapelApp[] = []
  const itemsCat: ItemCatalogo[] = []
  const vistos = new Map<string, number>()
  for (const f of leidos['catalogo.csv'] ?? []) {
    const err = (columna: string, mensaje: string) => {
      errores.push({ hoja: 'catalogo.csv', fila: f.linea, columna, mensaje })
      item.conError = true
    }
    const ticker = f.v('ticker').toUpperCase()
    const item: ItemCatalogo = { fila: f.linea, ticker: ticker || null, empresa: f.v('empresa'), sector: f.v('sector'), pais: f.v('pais'), ratio: null, conError: false }
    if (!ticker) err('ticker', 'Ticker vacío.')
    else if (vistos.has(ticker)) err('ticker', `Ticker repetido: ${ticker} ya está en la línea ${vistos.get(ticker)}.`)
    else vistos.set(ticker, f.linea)
    const r = leerNumero(f.v('ratio'))
    if (r === null) err('ratio', 'Ratio vacío.')
    else if (Number.isNaN(r)) err('ratio', `Ratio no válido: "${f.v('ratio')}".`)
    else if (r <= 0) err('ratio', `Ratio debe ser mayor que 0 (vale ${r}).`)
    else item.ratio = r
    itemsCat.push(item)
    if (ticker) catalogo.push({ ticker, empresa: item.empresa, sector: item.sector, pais: item.pais, ratio: item.ratio })
  }
  const enCatalogo = new Set(vistos.keys())

  // --- Movimientos ---
  const movimientos: MovApp[] = []
  const movsPlanilla: Movimiento[] = []
  const filasControl: FilaControl[] = []
  const ids = new Map<string, number>()
  const ops: Record<string, OperacionApp> = { compra: 'Compra', venta: 'Venta', dividendo: 'Dividendo', ratio: 'Ratio' }
  for (const f of leidos['movimientos.csv'] ?? []) {
    const columnasConError: string[] = []
    let conError = false
    const err = (columna: string, mensaje: string) => {
      errores.push({ hoja: 'movimientos.csv', fila: f.linea, columna, mensaje })
      conError = true
      if (!columnasConError.includes(columna)) columnasConError.push(columna)
    }
    const num = (c: string, minimo: 'mayor' | 'cero' | 'entero', obligatorio: boolean): number | null => {
      const x = leerNumero(f.v(c))
      if (x === null) {
        if (obligatorio) err(c, 'Obligatorio.')
        return null
      }
      if (Number.isNaN(x)) err(c, `No es un número: "${f.v(c)}".`)
      else if (minimo === 'mayor' && x <= 0) err(c, `Debe ser mayor que 0 (vale ${x}).`)
      else if (minimo === 'cero' && x < 0) err(c, `No puede ser negativo (vale ${x}).`)
      else if (minimo === 'entero' && !Number.isInteger(x)) err(c, `Tiene que ser un número entero (vale ${x}).`)
      else return x
      return null
    }
    const id = f.v('id') || `sin-id-${f.linea}`
    if (ids.has(id)) err('id', `Id repetido: ${id} ya está en la línea ${ids.get(id)}.`)
    else ids.set(id, f.linea)
    const fecha = leerFecha(f.v('fecha'))
    if (!f.v('fecha')) err('fecha', 'Obligatoria.')
    else if (!fecha) err('fecha', `Fecha inválida: "${f.v('fecha')}" (usar dd/mm/aaaa).`)
    const ticker = f.v('ticker').toUpperCase()
    if (!ticker) err('ticker', 'Obligatorio.')
    else if (leidos['catalogo.csv'] && !enCatalogo.has(ticker)) err('ticker', `${ticker} no está en el Catálogo.`)
    const operacion = ops[normalizar(f.v('operacion'))] ?? null
    if (!operacion) err('operacion', f.v('operacion') ? `"${f.v('operacion')}" no es Compra, Venta, Dividendo ni Ratio.` : 'Obligatoria.')
    const m: MovApp = { id, fecha: fecha ?? '', operacion: operacion ?? 'Compra', ticker, cantidad: null, precio: null, comision: null, ccl: null, dividendo: null, ratioNuevo: null }
    if (operacion === 'Dividendo') m.dividendo = num('dividendo_usd', 'mayor', true)
    else if (operacion === 'Ratio') {
      // CEDEARs recibidos: positivo, 0 (split sin CEDEARs) o negativo (reverse split).
      m.cantidad = num('cantidad', 'entero', true)
      m.ratioNuevo = num('ratio_nuevo', 'mayor', false)
      m.comision = num('comision_ars', 'cero', false)
      m.ccl = num('ccl', 'mayor', !!m.comision)
    } else if (operacion) {
      m.cantidad = num('cantidad', 'mayor', true)
      m.precio = num('precio_ars', operacion === 'Venta' ? 'mayor' : 'cero', true)
      m.comision = num('comision_ars', 'cero', false)
      m.ccl = num('ccl', 'mayor', !(operacion === 'Compra' && m.precio === 0 && !m.comision))
    }
    movimientos.push(m)
    // Como la planilla: Ratio = compra a cero (con su comisión, si la tuvo).
    const compra = m.operacion === 'Compra' || m.operacion === 'Venta' || m.operacion === 'Ratio'
    const precio = m.operacion === 'Ratio' ? 0 : m.precio
    movsPlanilla.push({
      fila: f.linea,
      fecha,
      operacion: m.operacion === 'Ratio' ? 'Compra' : m.operacion,
      ticker: ticker || null,
      cantidad: m.cantidad,
      precio,
      montoARS: compra && precio !== null && m.cantidad !== null ? precio * m.cantidad : null,
      comisionARS: compra ? (m.comision ?? 0) : null,
      ccl: m.ccl,
      montoUSD: m.dividendo,
      conError,
      ...(m.operacion === 'Ratio' ? { ratio: true, ratioNuevo: m.ratioNuevo } : {}),
    })
    filasControl.push({
      fila: f.linea,
      hasta: f.linea,
      ticker,
      cantidad: m.operacion === 'Dividendo' ? null : m.cantidad,
      estado: conError ? 'descartada' : 'usada',
      motivo: conError ? `error en ${columnasConError.join(', ')}` : '',
    })
  }

  // --- Relleno y ajustes ---
  const relleno = [...new Set((leidos['relleno.csv'] ?? []).map((f) => f.v('ticker').toUpperCase()).filter(Boolean))]
  let comisionPct = COMISION_INICIAL
  for (const f of leidos['ajustes.csv'] ?? []) {
    if (normalizar(f.v('clave')) !== 'comision_pct') continue
    const x = leerNumero(f.v('valor'))
    if (x === null || Number.isNaN(x) || x < 0 || x >= 20) errores.push({ hoja: 'ajustes.csv', fila: f.linea, columna: 'valor', mensaje: `Comisión no válida: "${f.v('valor')}" (entre 0 y 20). Se usa ${numeroCSV(COMISION_INICIAL)}.` })
    else comisionPct = x
  }

  return {
    tablas: { movimientos, catalogo, relleno, ajustes: { comisionPct } },
    datos: {
      movimientos: movsPlanilla,
      catalogo: itemsCat,
      errores,
      control: filasControl,
      // Sin relleno.csv (o vacío): la lista fija, como la planilla sin hoja «Relleno».
      relleno: leidos['relleno.csv'] ? relleno : null,
    },
    control,
    crudas,
  }
}

// ---------- importar desde el Excel ----------

export interface Importacion {
  tablas: TablasApp
  /** Filas de movimientos del Excel que no se importan (con error o descartadas), con el motivo. */
  descartados: FilaControl[]
  /** Papeles del Catálogo que no se importan (sin ticker o repetidos). */
  papelesDescartados: number
  /** Compras a cero convertidas en «Ratio». */
  ratios: number
}

/**
 * Del Excel leído a las tablas de la app.
 * - Movimientos: solo los que hoy se usan en los cálculos (mismo orden).
 *   Las compras a cero pasan a «Ratio», con el ratio nuevo calculado como
 *   en Ajustes › Cambios de ratio (el último es el del Catálogo).
 * - Catálogo: cada papel con ticker (el primero, si está repetido). Un
 *   ratio con error queda vacío: al leerlo, el papel sigue con error.
 * - Relleno: la hoja «Relleno» o, si no la hay, la lista fija.
 * - Comisión: `comisionPct` (la que ya tenía la carpeta, o la inicial).
 */
export function importarPlanilla(d: DatosPlanilla, comisionPct = COMISION_INICIAL): Importacion {
  const validos = movimientosValidos(d)
  const usadas = new Set(validos.map((m) => m.fila))
  const ratios = new Map(d.catalogo.filter((c) => !c.conError && c.ticker && c.ratio).map((c) => [c.ticker!, c.ratio!]))
  // Ratio nuevo de cada compra a cero con tenencia previa (por ticker y fecha).
  const ratioNuevo = new Map<string, number>()
  for (const t of new Set(validos.map((m) => m.ticker))) {
    const r = ratios.get(t)
    if (!r) continue
    const movsT = validos.filter((m) => m.ticker === t)
    const rev = revisarRatios(movsT, r, undefined)
    for (const c of rev.cambios) ratioNuevo.set(`${t} ${c.fecha}`, c.ratioNuevo)
  }
  // El ratio nuevo de la columna «Ratio nuevo» (Excel exportado por la app), si está.
  for (const m of d.movimientos) if (m.ratio && m.ratioNuevo && m.ticker && m.fecha) ratioNuevo.set(`${m.ticker} ${m.fecha}`, m.ratioNuevo)
  const ancho = String(validos.length).length
  const movimientos: MovApp[] = []
  let nRatios = 0
  // En el orden de la planilla (el mismo desempate dentro de cada día).
  for (const m of [...d.movimientos].sort((a, b) => a.fila - b.fila)) {
    if (!usadas.has(m.fila)) continue
    const id = `m${String(movimientos.length + 1).padStart(Math.max(4, ancho), '0')}`
    const base = { id, fecha: m.fecha!, ticker: m.ticker!, cantidad: null, precio: null, comision: null, ccl: null, dividendo: null, ratioNuevo: null }
    if (m.operacion === 'Dividendo') movimientos.push({ ...base, operacion: 'Dividendo', dividendo: m.montoUSD })
    else if (esCambioDeRatio({ fecha: m.fecha!, operacion: m.operacion!, montoARS: m.montoARS ?? 0, comisionARS: m.comisionARS ?? 0, cantidad: m.cantidad ?? 0, ratio: m.ratio })) {
      nRatios++
      movimientos.push({ ...base, operacion: 'Ratio', cantidad: m.cantidad, comision: m.comisionARS || null, ccl: m.ccl, ratioNuevo: ratioNuevo.get(`${m.ticker} ${m.fecha}`) ?? null })
    } else movimientos.push({ ...base, operacion: m.operacion!, cantidad: m.cantidad, precio: m.precio, comision: m.comisionARS, ccl: m.ccl })
  }
  const vistos = new Set<string>()
  const catalogo: PapelApp[] = []
  let papelesDescartados = 0
  for (const c of d.catalogo) {
    if (!c.ticker || vistos.has(c.ticker)) {
      papelesDescartados++
      continue
    }
    vistos.add(c.ticker)
    catalogo.push({ ticker: c.ticker, empresa: c.empresa, sector: c.sector, pais: c.pais, ratio: c.ratio })
  }
  const descartados = (d.control ?? []).filter((c) => c.estado === 'descartada' || (c.estado === 'usada' && !usadas.has(c.fila)))
  return {
    tablas: { movimientos, catalogo, relleno: d.relleno?.length ? [...d.relleno] : [...RELLENO], ajustes: { comisionPct } },
    descartados,
    papelesDescartados,
    ratios: nRatios,
  }
}
