// Mapa por país: trazados del mapa mundial de jsvectormap (MIT, instalado con
// npm). Solo se usan sus datos; el SVG lo dibuja la app. Se carga aparte, la
// primera vez que se abre Análisis.
import { h, s, vaciar } from './dom'
import { pct, SIN_DATOS } from './formato'
import type { Porcion } from './graficos'
import { codigoPais } from '../paises'

interface DatosMapa {
  width: number
  height: number
  paths: Record<string, { path: string; name: string }>
}

let datos: DatosMapa | null = null
let cargando: Promise<DatosMapa | null> | null = null

function cargar(): Promise<DatosMapa | null> {
  cargando ??= (async () => {
    const g = globalThis as unknown as { jsVectorMap?: { addMap: (n: string, m: DatosMapa) => void } }
    const previo = g.jsVectorMap
    g.jsVectorMap = { addMap: (_n, m) => (datos = m) }
    try {
      await import('jsvectormap/dist/maps/world.js')
    } catch {
      return null
    } finally {
      g.jsVectorMap = previo
    }
    return datos
  })()
  return cargando
}

const SIN_PAPELES = '#2a2a31'
/** Gris para un país que no se reconoce (no se puede ubicar en el mapa). */
export const GRIS_SIN_PAIS = '#9c9ca8'
// Extremos de la escala: el país con mayor % (t = 1) y los de menor % (t = 0).
const MAYOR = '#7a5cdb'
const MENOR = '#c4b7f2'

// Conversión entre sRGB («#rrggbb») y oklab.
type Terna = [number, number, number]
const lineal = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const gamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)

function aOklab(hex: string): Terna {
  const [r, g, b] = [1, 3, 5].map((i) => lineal(parseInt(hex.slice(i, i + 2), 16) / 255))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const n = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * n,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * n,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * n,
  ]
}

function aHex([L, a, b]: Terna): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const n = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * n,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * n,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * n,
  ]
  return '#' + rgb.map((c) => Math.round(255 * gamma(Math.min(1, Math.max(0, c)))).toString(16).padStart(2, '0')).join('')
}

const LAB_MAYOR = aOklab(MAYOR)
const LAB_MENOR = aOklab(MENOR)
/** Un solo violeta, mezclado en oklab: de MENOR (t = 0) a MAYOR (t = 1). */
export const violeta = (t: number): string => aHex(LAB_MENOR.map((x, i) => x + (LAB_MAYOR[i] - x) * t) as Terna)
/** Lugar en la escala, logarítmica: el mayor, 1; con 1/100 del mayor o menos, 0. */
export const intensidad = (peso: number, max: number) => Math.min(1, Math.max(0, 1 + Math.log(peso / max) / Math.log(100)))

export function pintarMapa(svg: SVGSVGElement, lista: HTMLElement, porPais: Porcion[], total: number) {
  const peso = new Map<string, number>()
  for (const p of porPais) {
    const c = codigoPais(p.nombre)
    if (c) peso.set(c, (peso.get(c) ?? 0) + p.valor / (total || 1))
  }
  // El mayor, solo entre los países reconocidos (los demás van en gris).
  const max = Math.max(0, ...peso.values())
  const color = (k: string) => {
    const x = peso.get(k) ?? 0
    return x > 0 ? violeta(intensidad(x, max)) : SIN_PAPELES
  }

  vaciar(lista)
  if (!total) lista.append(h('p', 'cap', SIN_DATOS))
  else
    for (const p of porPais) {
      const c = codigoPais(p.nombre)
      const i = h('i')
      i.style.background = c ? color(c) : GRIS_SIN_PAIS
      lista.append(h('div', c ? undefined : 'sin-pais', i, h('span', undefined, p.nombre), h('b', undefined, pct(p.valor / total, false))))
    }

  const dibujar = (m: DatosMapa | null) => {
    if (!svg.isConnected) return
    if (!m) {
      svg.classList.add('oculto')
      return
    }
    svg.classList.remove('oculto')
    svg.setAttribute('viewBox', `0 20 ${m.width} ${m.height - 40}`)
    vaciar(
      svg,
      ...Object.entries(m.paths).map(([k, p]) =>
        s('path', { d: p.path, fill: color(k), 'data-pais': k }, s('title', undefined, p.name + (peso.get(k) ? ` · ${pct(peso.get(k)!, false)}` : ''))),
      ),
    )
  }
  if (datos) dibujar(datos)
  else cargar().then(dibujar)
}
