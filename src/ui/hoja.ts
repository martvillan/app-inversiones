// Ventana que sube desde abajo (una sola, reutilizable).
import { $, h, vaciar, type Hijo } from './dom'

let ultimoFoco: Element | null = null
let alCerrar: (() => void) | null = null
export let hojaAbierta: string | null = null

let scrollDeseado = 0

/**
 * Lleva la hoja a la altura pedida al abrirla, o lo más abajo posible si el
 * contenido es más corto. Se vuelve a llamar si el contenido crece después
 * (por ejemplo, al dibujar un gráfico).
 */
export function reponerScroll() {
  const sheet = $('sheet')
  sheet.scrollTop = Math.min(scrollDeseado, sheet.scrollHeight - sheet.clientHeight)
}

/**
 * Abre la hoja con contenido nuevo, o con el bloque fijo del archivo.
 * Con `mantenerScroll` y la hoja ya abierta, conserva la posición de
 * desplazamiento (o queda abajo del todo si el contenido nuevo es más corto).
 */
export function abrir(id: string, contenido: Hijo[] | 'archivo', cerrar?: () => void, opciones: { mantenerScroll?: boolean } = {}) {
  const sheet = $('sheet')
  scrollDeseado = hojaAbierta && opciones.mantenerScroll ? sheet.scrollTop : 0
  if (!hojaAbierta) {
    ultimoFoco = document.activeElement
    // Una entrada en el historial por ventana: «Atrás» la cierra.
    history.pushState({ hoja: id }, '')
  }
  hojaAbierta = id
  alCerrar = cerrar ?? null
  const dinamica = $('hoja-dinamica')
  const archivo = $('hoja-archivo')
  if (contenido === 'archivo') {
    archivo.hidden = false
    vaciar(dinamica)
  } else {
    archivo.hidden = true
    vaciar(dinamica, ...contenido)
  }
  const ov = $('ov')
  ov.classList.add('show')
  reponerScroll()
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      ov.classList.add('open')
      ;($('sheet').querySelector('.x') as HTMLElement | null)?.focus({ preventScroll: true })
    }),
  )
}

/** Cierra la ventana abierta (✕, tocar afuera, Escape): vuelve una entrada atrás. */
export function cerrar() {
  if (!hojaAbierta) return
  if ((history.state as { hoja?: string } | null)?.hoja) history.back() // sigue en popstate
  else cerrarAhora()
}

function cerrarAhora() {
  const ov = $('ov')
  if (!ov.classList.contains('show')) return
  ov.classList.remove('open')
  hojaAbierta = null
  const f = alCerrar
  alCerrar = null
  setTimeout(() => {
    if (!ov.classList.contains('open')) ov.classList.remove('show')
  }, 230)
  ;(ultimoFoco as HTMLElement | null)?.focus?.({ preventScroll: true })
  f?.()
}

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

export function iniciarHoja() {
  // Botón Atrás de Android (o del navegador): cierra la ventana abierta.
  window.addEventListener('popstate', () => {
    if (hojaAbierta) cerrarAhora()
  })
  // Al recargar con una ventana abierta, la entrada quedó sin ventana.
  if ((history.state as { hoja?: string } | null)?.hoja) history.replaceState(null, '')
  $('sheet').addEventListener('click', (e) => {
    if ((e.target as Element).closest('[data-cerrar]')) cerrar()
  })
  $('ov').addEventListener('click', (e) => {
    if ((e.target as Element).id === 'ov') cerrar()
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cerrar()
  })
}
