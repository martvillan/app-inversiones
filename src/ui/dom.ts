// Construcción de DOM sin innerHTML con datos de la planilla (todo va como
// texto). Sin atributos style="…": la CSP los bloquea; los colores
// calculados se ponen con element.style (CSSOM), que sí está permitido.

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

export type Hijo = Node | string | null | undefined | false
type Attrs = Record<string, string | number | boolean | null | undefined>

function aplicar(e: Element, attrs?: Attrs | string) {
  if (typeof attrs === 'string') {
    if (attrs) e.setAttribute('class', attrs)
    return
  }
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue
    e.setAttribute(k, v === true ? '' : String(v))
  }
}

/** h('div', 'clase', hijos…) o h('div', { class, data-x… }, hijos…) */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | string, ...hijos: Hijo[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  aplicar(e, attrs)
  for (const x of hijos) if (x !== null && x !== undefined && x !== false) e.append(x)
  return e
}

const SVG = 'http://www.w3.org/2000/svg'
export function s(tag: string, attrs?: Attrs, ...hijos: Hijo[]): SVGElement {
  const e = document.createElementNS(SVG, tag)
  aplicar(e, attrs)
  for (const x of hijos) if (x !== null && x !== undefined && x !== false) e.append(x)
  return e
}

export function vaciar(e: Element, ...hijos: Hijo[]) {
  e.replaceChildren(...(hijos.filter((x) => x !== null && x !== undefined && x !== false) as (Node | string)[]))
}

/** Renglón etiqueta / valor. */
export function kv(etiqueta: Hijo, valor: Hijo, clase = '', extra = ''): HTMLDivElement {
  return h('div', `kv ${extra}`.trim(), h('span', undefined, etiqueta), h('b', clase, valor))
}

export function textoError(e: unknown): string {
  if (e instanceof DOMException || e instanceof Error) return `${e.name}: ${e.message}`
  return String(e)
}

/** Color estable para un texto (ticker, sector), como hex. */
export function colorDe(texto: string, saturacion = 0.62, luz = 0.55): string {
  let x = 0
  for (const c of texto) x = (x * 31 + c.charCodeAt(0)) >>> 0
  const hue = (x % 360) / 360
  const q = luz < 0.5 ? luz * (1 + saturacion) : luz + saturacion - luz * saturacion
  const p = 2 * luz - q
  const canal = (t: number) => {
    t = (t + 1) % 1
    const v = t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p
    return Math.round(v * 255).toString(16).padStart(2, '0')
  }
  return `#${canal(hue + 1 / 3)}${canal(hue)}${canal(hue - 1 / 3)}`
}

const SECTORES: Record<string, string> = {
  tecnologia: '#3b82f6', consumo: '#d97706', energia: '#e11d48', etf: '#0d9488', salud: '#10b981',
  finanzas: '#8b5cf6', comunicacion: '#ec4899', industria: '#a8a29e', materiales: '#ca8a04',
}
const sinAcentos = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
export const colorSector = (sector: string) => SECTORES[sinAcentos(sector)] ?? colorDe(sector, 0.45, 0.5)
export const normalizarTexto = sinAcentos
