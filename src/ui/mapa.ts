// Mapa por país: trazados del mapa mundial de jsvectormap (MIT, instalado con
// npm). Solo se usan sus datos; el SVG lo dibuja la app. Se carga aparte, la
// primera vez que se abre Análisis.
import { h, normalizarTexto, s, vaciar } from './dom'
import { pct, SIN_DATOS } from './formato'
import type { Porcion } from './graficos'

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

// País (texto libre del Catálogo) → código ISO del mapa.
const ISO: Record<string, string> = {
  'estados unidos': 'US', eeuu: 'US', 'ee.uu.': 'US', usa: 'US', argentina: 'AR', china: 'CN', brasil: 'BR', taiwan: 'TW',
  'paises bajos': 'NL', holanda: 'NL', japon: 'JP', canada: 'CA', 'reino unido': 'GB', alemania: 'DE', francia: 'FR',
  suiza: 'CH', irlanda: 'IE', india: 'IN', 'corea del sur': 'KR', corea: 'KR', mexico: 'MX', chile: 'CL', uruguay: 'UY',
  israel: 'IL', dinamarca: 'DK', suecia: 'SE', noruega: 'NO', espana: 'ES', italia: 'IT', australia: 'AU',
  sudafrica: 'ZA', belgica: 'BE', finlandia: 'FI', colombia: 'CO', peru: 'PE', luxemburgo: 'LU', kazajistan: 'KZ',
  rusia: 'RU', indonesia: 'ID', turquia: 'TR', 'nueva zelanda': 'NZ', austria: 'AT', portugal: 'PT', grecia: 'GR',
  polonia: 'PL', vietnam: 'VN', tailandia: 'TH', filipinas: 'PH', malasia: 'MY', 'arabia saudita': 'SA', egipto: 'EG',
}
export const codigoPais = (pais: string) => ISO[normalizarTexto(pais)] ?? null

const ACENTO = [0x7f, 0x5a, 0xf0]
const VACIO = [0x2a, 0x2a, 0x31]
function mezcla(t: number): string {
  return '#' + ACENTO.map((a, i) => Math.round(VACIO[i] + (a - VACIO[i]) * t).toString(16).padStart(2, '0')).join('')
}

export function pintarMapa(svg: SVGSVGElement, lista: HTMLElement, porPais: Porcion[], total: number) {
  const peso = new Map<string, number>()
  for (const p of porPais) {
    const c = codigoPais(p.nombre)
    if (c) peso.set(c, (peso.get(c) ?? 0) + p.valor / (total || 1))
  }
  const max = Math.max(0.0001, ...peso.values())
  const color = (k: string | null) => (k && peso.get(k) ? mezcla(0.3 + (0.7 * peso.get(k)!) / max) : mezcla(0))

  vaciar(lista)
  if (!total) lista.append(h('p', 'cap', SIN_DATOS))
  else
    for (const p of porPais) {
      const i = h('i')
      i.style.background = color(codigoPais(p.nombre))
      lista.append(h('div', undefined, i, h('span', undefined, p.nombre), h('b', undefined, pct(p.valor / total, false))))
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
        s('path', { d: p.path, fill: color(k) }, s('title', undefined, p.name + (peso.get(k) ? ` · ${pct(peso.get(k)!, false)}` : ''))),
      ),
    )
  }
  if (datos) dibujar(datos)
  else cargar().then(dibujar)
}
