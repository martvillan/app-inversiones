// Carga y edición de movimientos (etapa 3): validación del formulario,
// tenencia a una fecha, comisión, ids y los archivos que cambian al guardar.
// Funciones puras (sin DOM): las fuentes de precios y CCL llegan por el contexto.
import { splitImplicito, splitRedondo, textoSplit } from '../calculo/ratios'
import { escribirCSV, fechaCSV, leerNumero, numeroCSV } from './csv'
import { COLUMNAS, type LecturaTablas, type MovApp, type NombreArchivo, type OperacionApp } from './tablas'

export const OPERACIONES: readonly OperacionApp[] = ['Compra', 'Venta', 'Dividendo', 'Ratio']
/** Avisos: precio a más de 15% del CEDEAR en esa fecha; CCL a más de 25% del de esa fecha. */
export const AVISO_PRECIO = 0.15
export const AVISO_CCL = 0.25

/** Lo que tiene el formulario (texto, como lo escribió el usuario). */
export interface Borrador {
  /** Id del movimiento que se edita (no está al cargar uno nuevo). */
  id?: string
  operacion: OperacionApp
  fecha: string // ISO
  ticker: string
  cantidad: string
  precio: string
  ccl: string
  comision: string
  dividendo: string
  ratioNuevo: string
}

export type Campo = 'ticker' | 'fecha' | 'cantidad' | 'precio' | 'ccl' | 'comision' | 'dividendo' | 'ratioNuevo' | 'general'
export interface Mensaje {
  campo: Campo
  tipo: 'error' | 'aviso'
  texto: string
}

export interface PapelCarga {
  ticker: string
  empresa: string
  ratio: number | null
}

export interface ContextoCarga {
  hoy: string
  /** Papeles del catálogo sin errores. */
  catalogo: Map<string, PapelCarga>
  /** Todos los movimientos del archivo, en su orden. */
  movimientos: readonly MovApp[]
  /** Por índice: la fila no tiene errores (entra en los cálculos). */
  validos: readonly boolean[]
  /** Precio de un CEDEAR en pesos en una fecha (null = sin datos). */
  precioCedear(ticker: string, fecha: string): number | null
  /** CCL de una fecha (null = sin datos). */
  ccl(fecha: string): number | null
  /**
   * Split de Tiingo del papel cerca de esa fecha (±60 días): su factor, 1 si
   * no hubo, null si todavía no se conocen los splits.
   */
  splitEn?(ticker: string, fecha: string): number | null
}

/**
 * Ratio vigente justo antes de un split o cambio de ratio: el ratio nuevo del
 * cambio anterior del papel o, si no hay, el del catálogo (solo si este es el
 * último cambio y es nuevo, o el catálogo ya no tiene su ratio). null si no se sabe.
 */
export function ratioAntesDe(ctx: ContextoCarga, b: { id?: string; ticker: string; fecha: string }): number | null {
  const lista = ordenados(ctx.movimientos, ctx.validos).filter((m) => m.ticker === b.ticker && m.operacion === 'Ratio' && m.id !== b.id)
  const previos = lista.filter((m) => m.fecha <= b.fecha)
  const previo = previos.at(-1)
  if (previo?.ratioNuevo) return previo.ratioNuevo
  if (lista.some((m) => m.fecha > b.fecha)) return null
  const papel = ctx.catalogo.get(b.ticker)
  const propio = b.id ? ctx.movimientos.find((m) => m.id === b.id) : undefined
  if (!papel?.ratio || (propio?.operacion === 'Ratio' && propio.ratioNuevo === papel.ratio)) return null
  return papel.ratio
}

// ---------- números y textos ----------

/**
 * Número escrito en el formulario: «1.234,56», «1234,56», «1234.56» o
 * «1.234» (miles). null si está vacío; NaN si no es un número.
 */
export function leerNumeroForm(s: string): number | null {
  const x = s.trim().replace(/\s/g, '').replace(/^\$|^u\$s/i, '')
  if (/^\d{1,3}(\.\d{3})+$/.test(x)) return Number(x.replace(/\./g, ''))
  return leerNumero(x)
}

const sinMiles = new Intl.NumberFormat('es-AR', { useGrouping: false, maximumFractionDigits: 10 })
/** Número para un campo del formulario (coma decimal, sin miles). */
export const numeroForm = (n: number | null | undefined) => (n === null || n === undefined ? '' : sinMiles.format(n))

const miles = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const fechaAR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

/** Comisión en pesos: precio × cantidad × % ÷ 100, redondeada al centavo. */
export const comisionDe = (precio: number, cantidad: number, pct: number) => Math.round(precio * cantidad * pct) / 100

/** Id nuevo: m + el número siguiente al mayor (al menos 4 cifras). */
export function nuevoId(movs: readonly MovApp[]): string {
  let max = 0
  for (const m of movs) {
    const r = /^m(\d+)$/.exec(m.id)
    if (r) max = Math.max(max, Number(r[1]))
  }
  const ids = new Set(movs.map((m) => m.id))
  let n = max + 1
  while (ids.has(`m${String(n).padStart(4, '0')}`)) n++
  return `m${String(n).padStart(4, '0')}`
}

// ---------- tenencia ----------

/** Movimientos válidos, en el orden de los cálculos: por fecha y, en el mismo día, por posición en el archivo. */
function ordenados(movs: readonly MovApp[], validos: readonly boolean[]): MovApp[] {
  return movs
    .map((m, i) => ({ m, i }))
    .filter((x) => validos[x.i] && x.m.fecha)
    .sort((a, b) => (a.m.fecha < b.m.fecha ? -1 : a.m.fecha > b.m.fecha ? 1 : a.i - b.i))
    .map((x) => x.m)
}

const suma = (m: MovApp) => (m.operacion === 'Compra' || m.operacion === 'Ratio' ? (m.cantidad ?? 0) : m.operacion === 'Venta' ? -(m.cantidad ?? 0) : 0)

/** CEDEARs de un papel al final de una fecha (sin contar el movimiento `excluir`). */
export function tenenciaEn(movs: readonly MovApp[], validos: readonly boolean[], ticker: string, fecha: string, excluir?: string): number {
  let q = 0
  for (const m of ordenados(movs, validos)) {
    if (m.fecha > fecha) break
    if (m.ticker === ticker && m.id !== excluir) q = Math.max(0, q + suma(m))
  }
  return q
}

/** Ventas que superan la tenencia en su fecha: id → [cantidad, tenencia]. */
function ventasDeMas(movs: readonly MovApp[], validos: readonly boolean[], ticker: string): Map<string, [number, number]> {
  const r = new Map<string, [number, number]>()
  let q = 0
  for (const m of ordenados(movs, validos)) {
    if (m.ticker !== ticker) continue
    if (m.operacion === 'Venta' && (m.cantidad ?? 0) > q + 1e-9) r.set(m.id, [m.cantidad ?? 0, q])
    q = Math.max(0, q + suma(m))
  }
  return r
}

/** La lista después del cambio: el movimiento editado en su lugar, uno nuevo al final, uno borrado afuera. */
function conCambio(ctx: ContextoCarga, cambio: { mov?: MovApp; borrar?: string }): { movs: MovApp[]; validos: boolean[] } {
  const movs: MovApp[] = []
  const validos: boolean[] = []
  let puesto = false
  ctx.movimientos.forEach((m, i) => {
    if (m.id === cambio.borrar) return
    if (cambio.mov && m.id === cambio.mov.id) {
      movs.push(cambio.mov)
      validos.push(true)
      puesto = true
      return
    }
    movs.push(m)
    validos.push(ctx.validos[i])
  })
  if (cambio.mov && !puesto) {
    movs.push(cambio.mov)
    validos.push(true)
  }
  return { movs, validos }
}

/**
 * Ventas que, con este cambio, pasan a superar la tenencia (las que ya la
 * superaban antes, por ejemplo en datos importados, no se cuentan).
 */
export function ventasQueQuedanSinTenencia(ctx: ContextoCarga, cambio: { mov?: MovApp; borrar?: string; ticker: string }) {
  const antes = ventasDeMas(ctx.movimientos, ctx.validos, cambio.ticker)
  const d = conCambio(ctx, cambio)
  const despues = ventasDeMas(d.movs, d.validos, cambio.ticker)
  return [...despues]
    .filter(([id, [cant]]) => !(antes.has(id) && antes.get(id)![0] === cant) || id === cambio.mov?.id)
    .map(([id, [cantidad, tenencia]]) => ({ mov: d.movs.find((m) => m.id === id)!, cantidad, tenencia }))
}

// ---------- validación ----------

/**
 * Valida el formulario. `completo`: también avisa lo que falta (al tocar
 * Guardar); si no, solo lo que está mal en lo escrito.
 * Devuelve el movimiento listo para guardar si no hay errores.
 */
export function validar(b: Borrador, ctx: ContextoCarga, completo: boolean): { mensajes: Mensaje[]; mov: MovApp | null } {
  const mensajes: Mensaje[] = []
  const error = (campo: Campo, texto: string) => mensajes.push({ campo, tipo: 'error', texto })
  const aviso = (campo: Campo, texto: string) => mensajes.push({ campo, tipo: 'aviso', texto })
  const papel = ctx.catalogo.get(b.ticker)
  if (!b.ticker) completo && error('ticker', 'Elegí un papel del catálogo.')
  else if (!papel) error('ticker', `${b.ticker} no está en el catálogo.`)
  if (!b.fecha) completo && error('fecha', 'Falta la fecha.')
  else if (b.fecha > ctx.hoy) error('fecha', 'La fecha no puede ser futura.')

  const num = (campo: Campo, s: string, falta: string, regla: 'entero' | 'enteroLibre' | 'mayor' | 'cero') => {
    const x = leerNumeroForm(s)
    if (x === null) {
      if (completo && falta) error(campo, falta)
      return null
    }
    if (Number.isNaN(x)) error(campo, `No es un número: «${s.trim()}».`)
    else if (regla === 'entero' && (x <= 0 || !Number.isInteger(x))) error(campo, 'Tiene que ser un número entero mayor que cero.')
    else if (regla === 'enteroLibre' && !Number.isInteger(x)) error(campo, 'Tiene que ser un número entero (positivo, 0 o negativo).')
    else if (regla === 'mayor' && x <= 0) error(campo, 'Tiene que ser mayor que cero.')
    else if (regla === 'cero' && x < 0) error(campo, 'No puede ser negativa.')
    else return x
    return null
  }
  const mov: MovApp = { id: b.id ?? '', fecha: b.fecha, operacion: b.operacion, ticker: b.ticker, cantidad: null, precio: null, comision: null, ccl: null, dividendo: null, ratioNuevo: null }
  const tenencia = papel && b.fecha ? tenenciaEn(ctx.movimientos, ctx.validos, b.ticker, b.fecha, b.id) : null

  if (b.operacion === 'Dividendo') mov.dividendo = num('dividendo', b.dividendo, 'Falta el monto.', 'mayor')
  else if (b.operacion === 'Ratio') {
    // CEDEARs recibidos: positivo (te dieron más), 0 (no cambia la cantidad) o negativo (reverse split).
    mov.cantidad = num('cantidad', b.cantidad, 'Faltan los CEDEARs recibidos (0 si no cambió la cantidad).', 'enteroLibre')
    mov.ratioNuevo = num('ratioNuevo', b.ratioNuevo, 'Falta el ratio nuevo.', 'mayor')
    if (tenencia === 0) error('cantidad', `Al ${fechaAR(b.fecha)} no tenés CEDEARs de ${b.ticker}: un split o cambio de ratio necesita tenencia.`)
    else if (tenencia !== null && mov.cantidad !== null && tenencia + mov.cantidad <= 0)
      error('cantidad', `Al ${fechaAR(b.fecha)} tenés ${miles.format(tenencia)} CEDEARs de ${b.ticker}: un reverse split tiene que dejar al menos 1 (te quedarían ${miles.format(tenencia + mov.cantidad)}).`)
    // Aviso: el split en EE.UU. que explica el cambio no es «redondo» (n:1 o 1:n).
    const viejo = papel && b.fecha ? ratioAntesDe(ctx, b) : null
    if (tenencia && mov.cantidad !== null && tenencia + mov.cantidad > 0 && mov.ratioNuevo && viejo) {
      const s = splitImplicito(tenencia, tenencia + mov.cantidad, viejo, mov.ratioNuevo)
      if (!splitRedondo(s))
        aviso(
          'ratioNuevo',
          `Con ${miles.format(tenencia)} → ${miles.format(tenencia + mov.cantidad)} CEDEARs y el ratio de ${numeroForm(viejo)}:1 a ${numeroForm(mov.ratioNuevo)}:1, en EE.UU. sería un ${textoSplit(s).toLowerCase()}. ¿Son correctos los CEDEARs recibidos y el ratio nuevo?`,
        )
    }
  } else {
    mov.cantidad = num('cantidad', b.cantidad, 'Falta la cantidad.', 'entero')
    mov.precio = num('precio', b.precio, 'Falta el precio.', 'mayor')
    mov.ccl = num('ccl', b.ccl, 'Falta el CCL.', 'mayor')
    mov.comision = num('comision', b.comision, '', 'cero') ?? (leerNumeroForm(b.comision) === null ? 0 : null)
    if (b.operacion === 'Venta' && mov.cantidad !== null && tenencia !== null && mov.cantidad > tenencia + 1e-9)
      error('cantidad', `Al ${fechaAR(b.fecha)} tenés ${miles.format(tenencia)} CEDEARs de ${b.ticker}: no podés vender más.`)
    if (mov.precio !== null && papel && b.fecha) {
      const ref = ctx.precioCedear(b.ticker, b.fecha)
      if (ref) {
        const dif = (mov.precio - ref) / ref
        if (Math.abs(dif) > AVISO_PRECIO)
          aviso('precio', `Se aleja ${dif > 0 ? '+' : '−'}${miles.format(Math.abs(dif) * 100)}% del precio del CEDEAR ${b.fecha === ctx.hoy ? 'de hoy' : 'en esa fecha'} ($ ${miles.format(ref)}). ¿Es el papel correcto?`)
      }
    }
    if (mov.ccl !== null && b.fecha) {
      const ref = ctx.ccl(b.fecha)
      if (ref && Math.abs(mov.ccl - ref) / ref > AVISO_CCL) aviso('ccl', `Muy distinto del CCL ${b.fecha === ctx.hoy ? 'de hoy' : 'de esa fecha'} ($ ${miles.format(ref)}).`)
    }
  }

  // Otras ventas que, con este cambio, superarían la tenencia (por ejemplo, una compra con fecha posterior a la venta).
  const sinErrores = !mensajes.some((m) => m.tipo === 'error')
  if (sinErrores && papel && b.fecha && b.operacion !== 'Dividendo' && mov.cantidad !== null) {
    const conId = { ...mov, id: b.id ?? '\u0000nuevo' }
    const tickers = new Set([b.ticker])
    const anterior = b.id ? ctx.movimientos.find((m) => m.id === b.id) : undefined
    if (anterior && anterior.ticker !== b.ticker) tickers.add(anterior.ticker)
    for (const t of tickers)
      for (const v of ventasQueQuedanSinTenencia(ctx, { mov: conId, ticker: t }))
        if (v.mov.id !== conId.id) error('general', `Con este cambio, la venta de ${v.mov.ticker} del ${fechaAR(v.mov.fecha)} (${miles.format(v.cantidad)} CEDEARs) supera la tenencia de ese día (${miles.format(v.tenencia)}).`)
  }

  // Posible duplicado: mismo papel, día y operación, y misma cantidad (o monto, en dividendos).
  if (papel && b.fecha) {
    const igual = ctx.movimientos.find(
      (m, i) =>
        ctx.validos[i] &&
        m.id !== b.id &&
        m.ticker === b.ticker &&
        m.fecha === b.fecha &&
        m.operacion === b.operacion &&
        (b.operacion === 'Dividendo' ? mov.dividendo !== null && m.dividendo !== null && Math.abs(m.dividendo - mov.dividendo) < 0.005 : mov.cantidad !== null && m.cantidad === mov.cantidad),
    )
    if (igual) aviso('general', 'Ya hay un movimiento igual ese día. ¿Es un duplicado?')
  }
  return { mensajes, mov: mensajes.some((m) => m.tipo === 'error') ? null : mov }
}

/** Para borrar: ventas que quedarían sin tenencia. */
export function erroresAlBorrar(ctx: ContextoCarga, id: string): string[] {
  const m = ctx.movimientos.find((x) => x.id === id)
  if (!m) return []
  return ventasQueQuedanSinTenencia(ctx, { borrar: id, ticker: m.ticker }).map(
    (v) => `Sin este movimiento, la venta de ${v.mov.ticker} del ${fechaAR(v.mov.fecha)} (${miles.format(v.cantidad)} CEDEARs) supera la tenencia de ese día (${miles.format(v.tenencia)}).`,
  )
}

// ---------- archivos que cambian ----------

export function filaMovimiento(m: MovApp): string[] {
  return [m.id, fechaCSV(m.fecha), m.operacion, m.ticker, numeroCSV(m.cantidad), numeroCSV(m.precio), numeroCSV(m.comision), numeroCSV(m.ccl), numeroCSV(m.dividendo), numeroCSV(m.ratioNuevo)]
}

/** Último cambio de ratio (con ratio nuevo) de un papel, en el orden de los cálculos. */
function ultimoRatio(movs: readonly MovApp[], validos: readonly boolean[], ticker: string): MovApp | undefined {
  return ordenados(movs, validos)
    .filter((m) => m.ticker === ticker && m.operacion === 'Ratio' && m.ratioNuevo)
    .at(-1)
}

const redondearRatio = (r: number) => (Math.abs(r - Math.round(r)) < 1e-6 ? Math.round(r) : Math.round(r * 10000) / 10000)

export interface CambioRatioCatalogo {
  ticker: string
  antes: number | null
  despues: number
}

/**
 * Ratio del catálogo después del cambio: el ratio nuevo del último cambio de
 * ratio del papel. Si se borra el único cambio de ratio, vuelve al ratio
 * anterior (ratio nuevo × CEDEARs antes ÷ CEDEARs después × split de Tiingo
 * de esa fecha, como en la especificación 5.1), solo si el catálogo todavía
 * tiene el ratio de ese cambio.
 */
export function ratioCatalogoTras(ctx: ContextoCarga, cambio: { mov?: MovApp; borrar?: string }): CambioRatioCatalogo[] {
  const d = conCambio(ctx, cambio)
  const tickers = new Set<string>()
  const anterior = ctx.movimientos.find((m) => m.id === (cambio.mov?.id ?? cambio.borrar))
  if (anterior) tickers.add(anterior.ticker)
  if (cambio.mov) tickers.add(cambio.mov.ticker)
  const r: CambioRatioCatalogo[] = []
  for (const t of tickers) {
    const papel = ctx.catalogo.get(t)
    if (!papel) continue
    const antes = ultimoRatio(ctx.movimientos, ctx.validos, t)
    const despues = ultimoRatio(d.movs, d.validos, t)
    let nuevo: number | null = null
    if (despues && (despues.id !== antes?.id || despues.ratioNuevo !== antes?.ratioNuevo || despues.fecha !== antes?.fecha)) nuevo = despues.ratioNuevo
    else if (!despues && antes && papel.ratio === antes.ratioNuevo) {
      const antesDelCambio = tenenciaAntes(ctx, antes)
      // Con el split de Tiingo de esa fecha (si no se conoce, sin split).
      const split = ctx.splitEn?.(t, antes.fecha) ?? 1
      if (antesDelCambio && antesDelCambio + (antes.cantidad ?? 0) > 0) nuevo = redondearRatio(((antes.ratioNuevo! * antesDelCambio) / (antesDelCambio + (antes.cantidad ?? 0))) * split)
    }
    if (nuevo !== null && nuevo !== papel.ratio) r.push({ ticker: t, antes: papel.ratio, despues: nuevo })
  }
  return r
}

/** CEDEARs justo antes de un movimiento (en el orden de los cálculos). */
function tenenciaAntes(ctx: ContextoCarga, mov: MovApp): number | null {
  let q = 0
  for (const m of ordenados(ctx.movimientos, ctx.validos)) {
    if (m.id === mov.id) return q
    if (m.ticker === mov.ticker) q = Math.max(0, q + suma(m))
  }
  return null
}

/**
 * Textos nuevos de los archivos que cambian. Las filas que no cambian se
 * escriben como se leyeron (también las que tienen errores).
 */
export function archivosTras(
  lect: LecturaTablas,
  cambio: { mov?: MovApp; borrar?: string },
  ratios: readonly CambioRatioCatalogo[],
): [NombreArchivo, string][] {
  const crudas = lect.crudas['movimientos.csv'] ?? []
  const filas: string[][] = []
  let puesto = false
  lect.tablas.movimientos.forEach((m, i) => {
    if (m.id === cambio.borrar) return
    if (cambio.mov && m.id === cambio.mov.id) {
      filas.push(filaMovimiento(cambio.mov))
      puesto = true
    } else filas.push(crudas[i])
  })
  if (cambio.mov && !puesto) filas.push(filaMovimiento(cambio.mov))
  const r: [NombreArchivo, string][] = [['movimientos.csv', escribirCSV(COLUMNAS['movimientos.csv'], filas)]]
  if (ratios.length) {
    const iRatio = COLUMNAS['catalogo.csv'].indexOf('ratio')
    const cat = (lect.crudas['catalogo.csv'] ?? []).map((f) => [...f])
    for (const c of ratios) {
      const f = cat.find((x) => x[0].trim().toUpperCase() === c.ticker)
      if (f) f[iRatio] = numeroCSV(c.despues)
    }
    r.unshift(['catalogo.csv', escribirCSV(COLUMNAS['catalogo.csv'], cat)])
  }
  return r
}

/** ajustes.csv con otra comisión (las demás filas, como se leyeron). */
export function ajustesConComision(lect: LecturaTablas, pct: number): string {
  const filas = (lect.crudas['ajustes.csv'] ?? []).map((f) => [...f])
  const f = filas.find((x) => x[0].trim().toLowerCase() === 'comision_pct')
  if (f) f[1] = numeroCSV(pct)
  else filas.push(['comision_pct', numeroCSV(pct)])
  return escribirCSV(COLUMNAS['ajustes.csv'], filas)
}
