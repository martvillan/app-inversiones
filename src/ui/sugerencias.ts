// Campos con sugerencias (papel, sector, país) y el teclado del teléfono:
// al enfocar uno de estos campos, la ventana sube y ocupa el espacio libre
// de arriba, con el campo arriba de todo, para que la lista de sugerencias
// se vea entera sobre el teclado.
import { $, h, vaciar, type Hijo } from './dom'

// ---------- teclado ----------

const tactil = () => matchMedia('(pointer: coarse)').matches

/** Lleva el campo enfocado arriba de la ventana. */
function ajustar() {
  const input = document.activeElement as HTMLElement | null
  if (!input?.matches('[data-sug]')) return
  const sheet = $('sheet')
  const campo = input.closest<HTMLElement>('.f') ?? input
  sheet.scrollTop += campo.getBoundingClientRect().top - sheet.getBoundingClientRect().top - 8
}

/**
 * La parte visible de la pantalla (sin el teclado) en --vv-alto: la ventana
 * no queda tapada aunque el navegador no achique la página al abrir el
 * teclado. Con interactive-widget=resizes-content (viewport), además, la
 * página se achica.
 */
export function iniciarTeclado() {
  const vv = window.visualViewport
  const raiz = document.documentElement
  const medir = () => {
    if (!vv) return
    raiz.style.setProperty('--vv-alto', `${Math.round(vv.height)}px`)
    raiz.style.setProperty('--vv-arriba', `${Math.round(vv.offsetTop)}px`)
    // Mientras el teclado se abre, el campo sigue arriba.
    requestAnimationFrame(ajustar)
  }
  vv?.addEventListener('resize', medir)
  vv?.addEventListener('scroll', medir)
  medir()
  document.addEventListener('focusin', (e) => {
    const t = e.target as HTMLElement
    if (!t.matches?.('[data-sug]') || !tactil()) return
    $('sheet').classList.add('teclado')
    requestAnimationFrame(ajustar)
    setTimeout(ajustar, 350)
  })
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      if (!(document.activeElement as HTMLElement | null)?.matches?.('[data-sug]')) $('sheet').classList.remove('teclado')
    }, 250)
  })
}

// ---------- campo con sugerencias ----------

export interface Sugerencia {
  valor: string
  contenido: Hijo[]
}

/**
 * Conecta un input con su lista de sugerencias. `buscar` devuelve las
 * opciones para lo escrito (o un mensaje); `elegir`, al tocar una.
 * Devuelve una función para volver a mostrar la lista.
 */
export function conSugerencias(
  input: HTMLInputElement,
  caja: HTMLElement,
  buscar: (q: string) => { opciones: Sugerencia[]; vacio?: Hijo },
  elegir: (valor: string) => void,
): () => void {
  input.dataset.sug = '1'
  caja.classList.add('sug')
  caja.hidden = true
  const mostrar = () => {
    const r = buscar(input.value)
    vaciar(caja, ...r.opciones.map((o) => h('button', { type: 'button', 'data-valor': o.valor }, ...o.contenido)), !r.opciones.length ? r.vacio : null)
    caja.hidden = !caja.childElementCount
  }
  input.addEventListener('focus', mostrar)
  input.addEventListener('input', mostrar)
  input.addEventListener('blur', () => setTimeout(() => (caja.hidden = true), 200))
  // Tocar una opción no saca el foco del campo (el teclado no se cierra antes del clic).
  caja.addEventListener('mousedown', (e) => e.preventDefault())
  caja.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-valor]')
    if (!b) return
    caja.hidden = true
    elegir(b.dataset.valor!)
  })
  return mostrar
}
