// Ventana que sube desde abajo (una sola, reutilizable), con niveles: cada
// nivel es una entrada del historial, así «Atrás» de Android vuelve un nivel
// y desde el primero cierra la ventana.
import { $, h, vaciar, type Hijo } from './dom'

/** Contenido de un nivel: nodos armados, o una página fija de Ajustes (atributo data-pag del HTML). */
export type Contenido = Hijo[] | { pagina: string }

interface Nivel {
  id: string
  contenido: Contenido
  alCerrar: (() => void) | null
  /** Desplazamiento guardado al pasar a un nivel más adentro. */
  scroll: number
}

let ultimoFoco: Element | null = null
let niveles: Nivel[] = []
export let hojaAbierta: string | null = null

let scrollDeseado = 0

/** Página fija de Ajustes que se ve ahora (o null). */
export const paginaAbierta = () => {
  const c = niveles[niveles.length - 1]?.contenido
  return c && 'pagina' in c ? c.pagina : null
}

/**
 * Lleva la hoja a la altura pedida al abrirla, o lo más abajo posible si el
 * contenido es más corto. Se vuelve a llamar si el contenido crece después
 * (por ejemplo, al dibujar un gráfico).
 */
export function reponerScroll() {
  const sheet = $('sheet')
  sheet.scrollTop = Math.min(scrollDeseado, sheet.scrollHeight - sheet.clientHeight)
}

const estadoHistorial = () => history.state as { hoja?: string; nivel?: number } | null

/**
 * Abre la hoja en su primer nivel. Si ya está abierta, reemplaza el nivel de
 * arriba sin agregar otro (por ejemplo, al deslizar entre papeles).
 * Con `mantenerScroll` y la hoja ya abierta, conserva la posición de
 * desplazamiento (o queda abajo del todo si el contenido nuevo es más corto).
 */
export function abrir(id: string, contenido: Contenido, cerrar?: () => void, opciones: { mantenerScroll?: boolean } = {}) {
  const sheet = $('sheet')
  scrollDeseado = hojaAbierta && opciones.mantenerScroll ? sheet.scrollTop : 0
  const nivel: Nivel = { id, contenido, alCerrar: cerrar ?? null, scroll: 0 }
  if (!niveles.length) {
    ultimoFoco = document.activeElement
    niveles = [nivel]
    history.pushState({ hoja: id, nivel: 1 }, '')
  } else niveles[niveles.length - 1] = nivel
  mostrar()
}

/** Pasa a un nivel más adentro (con «‹» para volver). */
export function ir(id: string, contenido: Contenido) {
  if (!niveles.length) return abrir(id, contenido)
  niveles[niveles.length - 1].scroll = $('sheet').scrollTop
  niveles.push({ id, contenido, alCerrar: null, scroll: 0 })
  history.pushState({ hoja: id, nivel: niveles.length }, '')
  scrollDeseado = 0
  mostrar()
}

/** «‹»: vuelve un nivel (sigue en popstate). */
export function atras() {
  if (niveles.length < 2) return cerrar()
  if (estadoHistorial()?.nivel === niveles.length) history.back()
  else volverA(niveles.length - 1)
}

/** Cierra la ventana abierta (✕, tocar afuera, Escape): vuelve todas sus entradas del historial. */
export function cerrar() {
  if (!hojaAbierta) return
  const n = estadoHistorial()?.nivel
  if (n) history.go(-n) // sigue en popstate
  else cerrarAhora()
}

function volverA(k: number) {
  const salen = niveles.splice(k)
  salen.forEach((n) => n.alCerrar?.())
  scrollDeseado = niveles[k - 1].scroll
  mostrar()
}

function mostrar() {
  const top = niveles[niveles.length - 1]
  hojaAbierta = top.id
  const dinamica = $('hoja-dinamica')
  const ajustes = $('hoja-ajustes')
  if ('pagina' in top.contenido) {
    const pag = top.contenido.pagina
    ajustes.hidden = false
    ajustes.querySelectorAll<HTMLElement>('[data-pag]').forEach((p) => (p.hidden = p.dataset.pag !== pag))
    ajustes.querySelectorAll<HTMLElement>('[data-atras]').forEach((b) => (b.hidden = niveles.length < 2))
    vaciar(dinamica)
  } else {
    ajustes.hidden = true
    vaciar(dinamica, ...top.contenido)
    // Una ventana armada adentro de otro nivel también puede volver.
    if (niveles.length > 1) dinamica.querySelector('.sh')?.prepend(botonAtras())
  }
  const ov = $('ov')
  ov.classList.add('show')
  reponerScroll()
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      // Si se cerró antes de este cuadro (dos «Atrás» seguidos), no se reabre.
      if (!niveles.length) return
      ov.classList.add('open')
      const visible = [...$('sheet').querySelectorAll<HTMLElement>('.x')].find((b) => b.offsetParent)
      visible?.focus({ preventScroll: true })
    }),
  )
}

function cerrarAhora() {
  const ov = $('ov')
  if (!ov.classList.contains('show')) return
  ov.classList.remove('open')
  hojaAbierta = null
  const salen = niveles.reverse()
  niveles = []
  setTimeout(() => {
    if (!ov.classList.contains('open')) ov.classList.remove('show')
  }, 230)
  ;(ultimoFoco as HTMLElement | null)?.focus?.({ preventScroll: true })
  salen.forEach((n) => n.alCerrar?.())
}

const botonAtras = () => h('button', { class: 'x atras', type: 'button', 'data-atras': '1', 'aria-label': 'Volver' }, '‹')

/** Encabezado de una hoja: título (y ticker) con botón de cerrar. */
export function encabezadoHoja(titulo: Hijo, subtitulo?: Hijo, insignia?: Hijo): HTMLDivElement {
  return h(
    'div',
    'sh',
    insignia,
    h('span', 'nm', h('b', undefined, titulo), subtitulo ? h('small', undefined, subtitulo) : null),
    h('button', { class: 'x', type: 'button', 'data-cerrar': '1', 'aria-label': 'Cerrar' }, '✕'),
  )
}

/**
 * @param alIr se llama al tocar un elemento con data-ir="página" (navegación
 *   entre las páginas de Ajustes).
 */
export function iniciarHoja(alIr: (pagina: string) => void) {
  // Encabezado de cada página fija de Ajustes: «‹», título y ✕.
  document.querySelectorAll<HTMLElement>('#hoja-ajustes [data-pag]').forEach((p) => {
    const enc = encabezadoHoja(p.dataset.titulo ?? '')
    enc.prepend(botonAtras())
    p.prepend(enc)
  })
  // Botón Atrás de Android (o del navegador): vuelve un nivel o cierra.
  window.addEventListener('popstate', () => {
    if (!niveles.length) return
    const k = estadoHistorial()?.hoja ? (estadoHistorial()?.nivel ?? 0) : 0
    if (k <= 0) cerrarAhora()
    else if (k < niveles.length) volverA(k)
  })
  // Al recargar con una ventana abierta, la entrada quedó sin ventana.
  if (estadoHistorial()?.hoja) history.replaceState(null, '')
  $('sheet').addEventListener('click', (e) => {
    const t = e.target as Element
    const ir = t.closest<HTMLElement>('[data-ir]')
    if (ir?.dataset.ir) alIr(ir.dataset.ir)
    else if (t.closest('[data-atras]')) atras()
    else if (t.closest('[data-cerrar]')) cerrar()
  })
  $('ov').addEventListener('click', (e) => {
    if ((e.target as Element).id === 'ov') cerrar()
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cerrar()
  })
}
