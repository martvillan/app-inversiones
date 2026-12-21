// Ventana que sube desde abajo (una sola, reutilizable).
import { $, h, vaciar, type Hijo } from './dom'

let ultimoFoco: Element | null = null
let alCerrar: (() => void) | null = null
export let hojaAbierta: string | null = null

/** Abre la hoja con contenido nuevo, o con el bloque fijo del archivo. */
export function abrir(id: string, contenido: Hijo[] | 'archivo', cerrar?: () => void) {
  if (!hojaAbierta) ultimoFoco = document.activeElement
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
  $('sheet').scrollTop = 0
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      ov.classList.add('open')
      ;($('sheet').querySelector('.x') as HTMLElement | null)?.focus({ preventScroll: true })
    }),
  )
}

export function cerrar() {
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
