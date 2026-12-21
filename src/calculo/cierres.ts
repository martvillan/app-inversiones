// Cierres de mes (especificación, 5.4): último día de cada mes desde la
// primera operación, y hoy.
import { recorrer, type Fuentes, type Mov, type Recorrido } from './historia'

const finDeMes = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10)

export function fechasDeCierre(primera: string, hoy: string): string[] {
  const r: string[] = []
  let y = +primera.slice(0, 4)
  let m = +primera.slice(5, 7) - 1
  for (;;) {
    const d = finDeMes(y, m)
    if (d >= hoy) {
      r.push(hoy)
      return r
    }
    r.push(d)
    if (++m > 11) {
      m = 0
      y++
    }
  }
}

/** Un recorrido por cada cierre. Movimientos ordenados. */
export function instantaneas(movs: readonly Mov[], hoy: string, f: Fuentes): Recorrido[] {
  if (!movs.length) return []
  return fechasDeCierre(movs[0].fecha, hoy).map((d) => recorrer(movs, d, f))
}
