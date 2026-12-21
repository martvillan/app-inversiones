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

const ACENTO = [0x7f, 0x5a, 0xf0]
const VACIO = [0x2a, 0x2a, 0x31]
/** Gris para un país que no se reconoce (no se puede ubicar en el mapa). */
export const GRIS_SIN_PAIS = '#9c9ca8'
/** Un solo violeta (el acento), de VACIO (t = 0) a ACENTO pleno (t = 1). */
export function violeta(t: number): string {
  return '#' + ACENTO.map((a, i) => Math.round(VACIO[i] + (a - VACIO[i]) * t).toString(16).padStart(2, '0')).join('')
}
/** Intensidad según el peso: el mayor, pleno; ninguno con peso por debajo del 25 %. */
export const intensidad = (peso: number, max: number) => (peso > 0 ? 0.25 + (0.75 * peso) / (max || 1) : 0)

export function pintarMapa(svg: SVGSVGElement, lista: HTMLElement, porPais: Porcion[], total: number) {
  const peso = new Map<string, number>()
  for (const p of porPais) {
    const c = codigoPais(p.nombre)
    if (c) peso.set(c, (peso.get(c) ?? 0) + p.valor / (total || 1))
  }
  const max = Math.max(0, ...porPais.map((p) => p.valor / (total || 1)), ...peso.values())
  const color = (k: string | null) => violeta(k ? intensidad(peso.get(k) ?? 0, max) : 0)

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
