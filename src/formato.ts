// Formatos argentinos: 1.234,56 y día/mes/año.

const fmtCache = new Map<string, Intl.NumberFormat>()

function fmt(min: number, max: number): Intl.NumberFormat {
  const clave = `${min}-${max}`
  let f = fmtCache.get(clave)
  if (!f) {
    f = new Intl.NumberFormat('es-AR', { minimumFractionDigits: min, maximumFractionDigits: max })
    fmtCache.set(clave, f)
  }
  return f
}

/** 1234.5 → "1.234,50" */
export function numero(n: number | null | undefined, decimales = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return ''
  return fmt(decimales, decimales).format(n)
}

/** Cantidades: sin decimales si es entero, hasta 6 si no. */
export function cantidad(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return ''
  return fmt(0, 6).format(n)
}

/** "2026-03-05" → "05/03/2026" (sin pasar por Date: no hay zona horaria). */
export function fechaISOaAR(iso: string | null | undefined): string {
  if (!iso) return ''
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso
}

/** Marca de tiempo (ms) → "05/03/2026 14:07:09" en la hora local del equipo. */
export function fechaHora(ms: number | null | undefined): string {
  if (!ms) return ''
  const d = new Date(ms)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
