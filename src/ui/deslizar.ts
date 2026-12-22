// Detalle de un papel: deslizar a la izquierda o a la derecha pasa al papel
// siguiente o anterior de la lista de Cartera (especificación, 6.1).

export type Direccion = 'siguiente' | 'anterior'

/** Recorrido mínimo, en px, para que cuente como deslizamiento. */
export const MIN_DESLIZAR = 60
/** Zona de los bordes de la pantalla reservada para el gesto «atrás» de Android. */
export const BORDE = 32

interface Punto {
  x: number
  y: number
}

/**
 * Dirección de un gesto horizontal, o null si no lo es: corto, más vertical
 * que horizontal (desplazar la ventana) o empezado en un borde de la pantalla.
 * Dedo hacia la izquierda: siguiente; hacia la derecha: anterior.
 */
export function direccionGesto(inicio: Punto, fin: Punto, ancho: number): Direccion | null {
  if (inicio.x < BORDE || inicio.x > ancho - BORDE) return null
  const dx = fin.x - inicio.x
  const dy = fin.y - inicio.y
  if (Math.abs(dx) < MIN_DESLIZAR || Math.abs(dx) < 1.5 * Math.abs(dy)) return null
  return dx < 0 ? 'siguiente' : 'anterior'
}

/** El papel anterior o siguiente de la lista; null en los extremos (no da la vuelta) o si no está. */
export function vecino(lista: readonly string[], t: string, dir: Direccion): string | null {
  const i = lista.indexOf(t)
  if (i < 0) return null
  return lista[dir === 'siguiente' ? i + 1 : i - 1] ?? null
}

/**
 * Escucha los gestos sobre la ventana. `actual()` da el ticker del detalle
 * abierto (o null); `ir` muestra otro papel. Eventos táctiles pasivos: no
 * frenan el desplazamiento vertical y no se cancelan como los pointer events.
 */
export function iniciarDeslizar(zona: HTMLElement, actual: () => string | null, lista: () => string[], ir: (t: string, dir: Direccion) => void) {
  let inicio: Punto | null = null
  zona.addEventListener(
    'touchstart',
    (e) => {
      inicio = null
      if (e.touches.length !== 1 || !actual()) return
      // Sobre un gráfico, el dedo mueve la línea del gráfico.
      if ((e.target as Element).closest('.ch')) return
      inicio = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    },
    { passive: true },
  )
  zona.addEventListener('touchcancel', () => (inicio = null), { passive: true })
  zona.addEventListener(
    'touchend',
    (e) => {
      const desde = inicio
      inicio = null
      const t = actual()
      if (!desde || !t || e.touches.length || e.changedTouches.length !== 1) return
      const c = e.changedTouches[0]
      const dir = direccionGesto(desde, { x: c.clientX, y: c.clientY }, window.innerWidth)
      if (!dir) return
      const otro = vecino(lista(), t, dir)
      if (otro) ir(otro, dir)
    },
    { passive: true },
  )
}
