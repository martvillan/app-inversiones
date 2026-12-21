// Ratio (CEDEARs por acción) en fechas pasadas (especificación, 5.1).
// Un cambio de ratio se carga como Compra con Precio 0.
// ratio anterior = ratio actual × cantidad antes ÷ cantidad después.

export interface MovRatio {
  fecha: string
  operacion: 'Compra' | 'Venta' | 'Dividendo'
  cantidad: number | null
  montoARS: number | null
  comisionARS: number | null
}

/** Compra con Precio 0 (Monto ARS 0); la comisión, si la hay, no cambia eso. */
export const esCambioDeRatio = (m: MovRatio) => m.operacion === 'Compra' && !m.montoARS && (m.cantidad ?? 0) > 0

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
      if (esCambioDeRatio(m) && q > 0) cambios.push({ fecha: m.fecha, factor: q / (q + n) })
      q += n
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
