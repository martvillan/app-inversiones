// Ratio (CEDEARs por acción) en fechas pasadas (especificación, 5.1).
// Un split o cambio de ratio se carga como Compra con Precio 0 (en la app,
// la operación «Ratio», que puede tener 0 CEDEARs recibidos o un número
// negativo en un reverse split).
// ratio anterior (en acciones de hoy) = ratio actual × cantidad antes ÷ cantidad después.

export interface MovRatio {
  fecha: string
  operacion: 'Compra' | 'Venta' | 'Dividendo'
  cantidad: number | null
  montoARS: number | null
  comisionARS: number | null
  /** Split o cambio de ratio cargado como tal (operación «Ratio»): puede tener 0 o menos CEDEARs. */
  ratio?: boolean
}

/**
 * Split o cambio de ratio: una operación «Ratio», o (en la planilla) una
 * compra con Precio 0 (Monto ARS 0) y cantidad; la comisión, si la hay, no
 * cambia eso.
 */
export const esCambioDeRatio = (m: MovRatio) => m.operacion === 'Compra' && (m.ratio === true || (!m.montoARS && (m.cantidad ?? 0) > 0))

export interface CambioRatio {
  fecha: string
  /** cantidad antes ÷ cantidad después */
  factor: number
}

/** Cambios de ratio de un papel, con su factor. Movimientos ordenados. */
export function cambiosDeRatio(movs: readonly MovRatio[]): CambioRatio[] {
  const cambios: CambioRatio[] = []
  let q = 0
  for (const m of movs) {
    const n = m.cantidad ?? 0
    if (m.operacion === 'Compra') {
      // 0 CEDEARs (factor 1): split en EE.UU. con cambio de ratio que no cambia la cantidad.
      if (esCambioDeRatio(m) && q > 0 && q + n > 0) cambios.push({ fecha: m.fecha, factor: q / (q + n) })
      q = Math.max(0, q + n)
    } else if (m.operacion === 'Venta') q = Math.max(0, q - n)
  }
  return cambios
}

/** Ratio vigente en una fecha (el cambio rige desde su propia fecha). */
export function ratioEn(ratioActual: number, cambios: readonly CambioRatio[], fecha: string): number {
  let r = ratioActual
  for (const c of cambios) if (fecha < c.fecha) r *= c.factor
  return r
}

// ---------- Revisión de cambios de ratio y splits (ventana del archivo) ----------

export interface CambioRevisado {
  /** Fecha de la compra a cero. */
  fecha: string
  /** CEDEARs antes y después de la compra a cero. */
  antes: number
  despues: number
  /** Ratio vigente después del cambio (el del Catálogo, si es el último). */
  ratioNuevo: number
  /** Ratio anterior calculado: nuevo × antes ÷ después × split; null si todavía no se conocen los splits. */
  ratioViejo: number | null
  /** Split de Tiingo asociado (el más cercano dentro de ±60 días), o null. */
  split: { fecha: string; factor: number } | null
  nota: string
}

export interface RevisionRatios {
  cambios: CambioRevisado[]
  /** Splits de Tiingo con tenencia y sin compra a cero cerca. */
  splitsSinCambio: { fecha: string; factor: number }[]
  /** false: el historial guardado todavía no trae los splits. */
  splitsConocidos: boolean
}

const DIAS_ASOCIAR = 60

/** «Split 25:1» o «Reverse split 1:10». */
export function textoSplit(f: number): string {
  const x = (v: number) => Number(v.toFixed(4)).toString().replace('.', ',')
  return f >= 1 ? `Split ${x(f)}:1` : `Reverse split 1:${x(1 / f)}`
}

/**
 * Split en EE.UU. que explica un cambio (el valor de la tenencia no cambia):
 * CEDEARs después ÷ antes × ratio viejo ÷ ratio nuevo. 1 = sin split.
 */
export const splitImplicito = (antes: number, despues: number, ratioViejo: number, ratioNuevo: number) => (despues / antes) * (ratioViejo / ratioNuevo)

/** Un factor de split «redondo» (n:1 o 1:n, con 1% de tolerancia). */
export function splitRedondo(f: number): boolean {
  if (!(f > 0)) return false
  const g = f >= 1 ? f : 1 / f
  return Math.abs(g - Math.round(g)) / g <= 0.01
}
const dias = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000

/**
 * Revisa los cambios de ratio de un papel (compras a cero con tenencia
 * previa) y los splits que informa Tiingo. Movimientos ordenados.
 * `splits` undefined = todavía no se conocen.
 */
export function revisarRatios(movs: readonly MovRatio[], ratioActual: number, splits: readonly [string, number][] | undefined): RevisionRatios {
  // Cantidad antes y después de cada compra a cero, y tenencia en cada fecha.
  const eventos: { fecha: string; antes: number; despues: number }[] = []
  const tenencia: [string, number][] = []
  let q = 0
  for (const m of movs) {
    const n = m.cantidad ?? 0
    if (m.operacion === 'Compra') {
      if (esCambioDeRatio(m) && q > 0 && q + n > 0) eventos.push({ fecha: m.fecha, antes: q, despues: q + n })
      q = Math.max(0, q + n)
    } else if (m.operacion === 'Venta') q = Math.max(0, q - n)
    tenencia.push([m.fecha, q])
  }
  const habia = (fecha: string) => {
    let x = 0
    for (const [f, c] of tenencia) if (f < fecha) x = c
    return x > 0
  }

  // Cada split se asocia con la compra a cero más cercana (±60 días).
  const libres = [...(splits ?? [])].filter(([f]) => habia(f))
  const asociado = new Map<number, { fecha: string; factor: number }>()
  for (const [i, ev] of eventos.entries()) {
    let mejor = -1
    for (const [j, [f]] of libres.entries()) if (dias(f, ev.fecha) <= DIAS_ASOCIAR && (mejor < 0 || dias(f, ev.fecha) < dias(libres[mejor][0], ev.fecha))) mejor = j
    if (mejor >= 0) {
      const [[f, x]] = libres.splice(mejor, 1)
      asociado.set(i, { fecha: f, factor: x })
    }
  }

  // Ratio después de cada cambio: el actual, deshaciendo los cambios posteriores.
  const cambios: CambioRevisado[] = []
  let ratio = ratioActual
  for (let i = eventos.length - 1; i >= 0; i--) {
    const ev = eventos[i]
    const split = asociado.get(i) ?? null
    const factor = ev.despues / ev.antes
    const ratioViejo = splits === undefined ? null : ratio * (ev.antes / ev.despues) * (split?.factor ?? 1)
    const x = (v: number) => Number(v.toFixed(4)).toString().replace('.', ',')
    const acreditado = split && split.fecha !== ev.fecha ? `; acreditado ${Math.round(dias(split.fecha, ev.fecha))} días ${split.fecha < ev.fecha ? 'después' : 'antes'}` : ''
    const nota =
      splits === undefined
        ? 'Todavía no se conocen los splits de Tiingo (se están descargando).'
        : !split
          ? ev.despues === ev.antes
            ? 'Sin split en EE.UU. y sin CEDEARs recibidos.'
            : 'Cambio de ratio del CEDEAR, sin split en EE.UU.'
          : ev.despues === ev.antes
            ? `${textoSplit(split.factor)} en EE.UU.; BYMA cambió el ratio y no se acreditaron CEDEARs${acreditado}.`
            : Math.abs(split.factor - factor) / factor > 0.01
              ? `${textoSplit(split.factor)} en EE.UU. y los CEDEARs se multiplicaron por ${x(factor)}: también cambió el ratio del CEDEAR.`
              : `${textoSplit(split.factor)} en EE.UU.${acreditado}.`
    cambios.unshift({ ...ev, ratioNuevo: ratio, ratioViejo, split, nota })
    // Hacia atrás, el ratio vigente antes de este cambio.
    ratio = ratioViejo ?? ratio * (ev.antes / ev.despues)
  }
  return { cambios, splitsSinCambio: libres.map(([fecha, factor]) => ({ fecha, factor })), splitsConocidos: splits !== undefined }
}
