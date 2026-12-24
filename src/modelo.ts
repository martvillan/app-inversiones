// Arma, a partir de lo guardado (planilla, precios, historial y CCL), todo
// lo que muestran las pantallas. Se recalcula solo cuando cambian los datos.
import { instantaneas } from './calculo/cierres'
import { cambiosDeRatio } from './calculo/ratios'
import { ordenar, recorrer, type Fuentes, type Mov, type Recorrido } from './calculo/historia'
import { cclEnFecha, type SerieCCL } from './fuentes/cclHistorial'
import { cierreEn, conSplits, factorSplitsDesde, type HistorialTicker } from './fuentes/historial'
import type { DatosPlanilla, FilaControl, ItemCatalogo } from './planilla'
import { codigoPais } from './paises'
import type { PreciosGuardados } from './precios'

export interface Papel {
  ticker: string
  empresa: string
  sector: string
  pais: string
  ratio: number | null
}

export interface Modelo {
  hoy: string
  catalogo: Map<string, Papel>
  movs: Mov[]
  dividendos: Mov[]
  ahora: Recorrido
  cierres: Recorrido[]
  /** Precio de hoy (USD) por ticker. */
  precioHoy: (t: string) => number | null
  cclHoy: number | null
  /** CCL de una fecha (null = hoy). */
  ccl: (fecha: string | null) => number | null
  advertencias: string[]
  /** Precios (pasados en acciones de hoy), dividendos de SPY y ratios usados en los cálculos. */
  fuentes: Fuentes
}

export interface EntradaModelo {
  datos: DatosPlanilla
  precios: PreciosGuardados | undefined
  historial: Map<string, HistorialTicker>
  serieCCL: SerieCCL
  hoy: string
}

function papel(c: ItemCatalogo): Papel | null {
  if (!c.ticker) return null
  return { ticker: c.ticker, empresa: c.empresa || c.ticker, sector: c.sector || '—', pais: c.pais || '—', ratio: c.ratio }
}

/** Movimientos válidos (las filas con error no entran en los cálculos). */
export function movimientosValidos(d: DatosPlanilla): Mov[] {
  const salida: Mov[] = []
  for (const m of d.movimientos) {
    if (m.conError || !m.fecha || !m.operacion || !m.ticker) continue
    if (m.operacion === 'Dividendo') {
      if (!m.montoUSD) continue
      salida.push({ fila: m.fila, fecha: m.fecha, operacion: 'Dividendo', ticker: m.ticker, cantidad: 0, montoARS: 0, comisionARS: 0, ccl: 0, montoUSD: m.montoUSD })
    } else if (m.ratio) {
      // Split o cambio de ratio: también con 0 CEDEARs o un número negativo.
      if (m.cantidad === null) continue
      const comision = m.comisionARS ?? 0
      if (!m.ccl && comision > 0) continue
      salida.push({ fila: m.fila, fecha: m.fecha, operacion: 'Compra', ticker: m.ticker, cantidad: m.cantidad, montoARS: 0, comisionARS: comision, ccl: m.ccl || 1, montoUSD: 0, ratio: true })
    } else {
      if (!m.cantidad || m.montoARS === null) continue
      const comision = m.comisionARS ?? 0
      // Cambio de ratio (Precio 0): el CCL puede faltar; solo se usa si hay comisión.
      if (!m.ccl && (m.montoARS > 0 || comision > 0)) continue
      salida.push({
        fila: m.fila, fecha: m.fecha, operacion: m.operacion, ticker: m.ticker, cantidad: m.cantidad,
        montoARS: m.montoARS, comisionARS: comision, ccl: m.ccl || 1, montoUSD: 0,
        // Compra a cero de la planilla: split o cambio de ratio, como la operación «Ratio».
        ...(m.operacion === 'Compra' && m.montoARS === 0 ? { ratio: true } : {}),
      })
    }
  }
  return ordenar(salida)
}

/**
 * Control de movimientos (sin montos): el de la planilla, más lo que se
 * descarta al armar el modelo (papel con error en el Catálogo).
 */
export function controlMovimientos(d: DatosPlanilla): FilaControl[] {
  const sanos = new Set(d.catalogo.filter((c) => !c.conError && c.ticker).map((c) => c.ticker!))
  const conError = new Set(d.catalogo.filter((c) => c.conError && c.ticker && !sanos.has(c.ticker)).map((c) => c.ticker!))
  const usadas = new Set(movimientosValidos(d).map((m) => m.fila))
  return (d.control ?? []).map((c) => {
    if (c.estado !== 'usada') return c
    if (conError.has(c.ticker)) return { ...c, estado: 'descartada', motivo: 'el papel tiene un error en el Catálogo' }
    if (!usadas.has(c.fila)) return { ...c, estado: 'descartada', motivo: 'datos incompletos' }
    return c
  })
}

/**
 * Países (columna Location) de los papeles de Movimientos que no se pueden
 * ubicar en el mapa: un aviso por país, con sus papeles.
 */
export function paisesNoReconocidos(tickers: string[], catalogo: Map<string, Papel>): string[] {
  const porPais = new Map<string, Set<string>>()
  for (const t of tickers) {
    const pais = catalogo.get(t)?.pais ?? ''
    if (codigoPais(pais)) continue
    if (!porPais.has(pais)) porPais.set(pais, new Set())
    porPais.get(pais)!.add(t)
  }
  return [...porPais].map(
    ([pais, ts]) =>
      `País no reconocido: ${pais ? `«${pais}»` : '(vacío)'} (papeles: ${[...ts].sort().join(', ')}). Corregilo en la columna Location del Catálogo, en inglés o en español; mientras tanto no se pinta en el mapa.`,
  )
}

export function armarModelo(e: EntradaModelo): Modelo {
  const catalogo = new Map<string, Papel>()
  for (const c of e.datos.catalogo) {
    const p = c.conError ? null : papel(c)
    if (p && !catalogo.has(p.ticker)) catalogo.set(p.ticker, p)
  }
  const movs = movimientosValidos(e.datos).filter((m) => catalogo.has(m.ticker))
  const precioHoy = (t: string) => {
    const p = e.precios?.porTicker[t]?.precio
    return typeof p === 'number' && p > 0 ? p : null
  }
  const cclHoy = e.precios?.ccl?.valor ?? null

  // Fechas de los cambios de ratio (compras a cero) de cada papel.
  const cambios = new Map<string, string[]>()
  for (const t of new Set(movs.map((m) => m.ticker))) {
    const c = cambiosDeRatio(movs.filter((m) => m.ticker === t)).map((x) => x.fecha)
    if (c.length) cambios.set(t, c)
  }
  /**
   * Precio de una fecha pasada en acciones de hoy: el cierre de Tiingo (sin
   * ajustar) ÷ los splits posteriores. Las cantidades ya están en CEDEARs de
   * hoy (ratioEn), así que el valor no salta ni con el split ni con la
   * acreditación. Si el historial no trae splits (versión anterior) y el
   * papel tiene un cambio de ratio posterior, «Sin datos»: no se sabe si
   * hubo split.
   */
  const precioPasado = (t: string, fecha: string): number | null => {
    const h = e.historial.get(t)
    const c = cierreEn(h, fecha)
    if (c === null) return null
    if (!conSplits(h)) return cambios.get(t)?.some((f) => f > fecha) ? null : c
    return c / factorSplitsDesde(h, fecha)
  }
  const spy = e.historial.get('SPY')
  const fuentes: Fuentes = {
    precio: (t, fecha) => (fecha >= e.hoy ? precioHoy(t) : precioPasado(t, fecha)),
    // Dividendo por acción de hoy (ajustado por splits posteriores, como el precio).
    dividendosSPY: (spy?.dividendos ?? []).map(([f, d]): [string, number] => [f, d / factorSplitsDesde(spy, f)]),
    ratio: (t) => catalogo.get(t)?.ratio ?? 0,
  }

  // CCL de fechas pasadas: ArgentinaDatos; respaldo, interpolación entre los
  // CCL de los movimientos y el de hoy.
  const puntos: [string, number][] = movs.filter((m) => m.montoARS > 0 && m.ccl > 0).map((m) => [m.fecha, m.ccl])
  if (cclHoy) puntos.push([e.hoy, cclHoy])
  const memo = new Map<string, number | null>()
  const ccl = (fecha: string | null) => {
    if (fecha === null || fecha >= e.hoy) return cclHoy
    if (!memo.has(fecha)) memo.set(fecha, cclEnFecha(e.serieCCL, fecha, puntos)?.valor ?? null)
    return memo.get(fecha)!
  }

  const ahora = recorrer(movs, e.hoy, fuentes)
  const cierres = instantaneas(movs, e.hoy, fuentes)
  return {
    hoy: e.hoy,
    catalogo,
    movs,
    dividendos: movs.filter((m) => m.operacion === 'Dividendo'),
    ahora,
    cierres,
    precioHoy,
    cclHoy,
    ccl,
    advertencias: [...ahora.advertencias, ...paisesNoReconocidos(movs.map((m) => m.ticker), catalogo)],
    fuentes,
  }
}
