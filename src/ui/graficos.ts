// Gráficos SVG propios: líneas (con lectura al tocar), barras y tortas.
// Los colores van como atributos de presentación (hex), no como style.
import { h, s, vaciar } from './dom'
import { convertir, dinero, eje, fecha, mesCorto, pct, SIN_DATOS } from './formato'

export interface Serie {
  nombre: string
  color: string
  valores: (number | null)[]
  punteada?: boolean
}

interface Linea {
  tipo: 'linea'
  salida: HTMLElement
  fechas: string[]
  hoy: string
  series: Serie[]
}
export interface Barra {
  etiqueta: string
  titulo: string
  partes: { nombre: string; color: string; valor: number; fecha: string | null }[]
}
interface Barras {
  tipo: 'barras'
  salida: HTMLElement
  barras: Barra[]
  inclinadas: boolean
}

const graficos = new Map<SVGSVGElement, Linea | Barras>()
const observador = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((es) => es.forEach((e) => dibujar(e.target as SVGSVGElement))) : null

function registrar(svg: SVGSVGElement, g: Linea | Barras) {
  graficos.set(svg, g)
  observador?.observe(svg)
  dibujar(svg)
}

export const lineas = (svg: SVGSVGElement, salida: HTMLElement, fechas: string[], hoy: string, series: Serie[]) =>
  registrar(svg, { tipo: 'linea', salida, fechas, hoy, series })
export const barras = (svg: SVGSVGElement, salida: HTMLElement, b: Barra[], inclinadas: boolean) =>
  registrar(svg, { tipo: 'barras', salida, barras: b, inclinadas })

/** Vuelve a dibujar todos (p. ej. al cambiar u$s / $). */
export function redibujar() {
  for (const svg of [...graficos.keys()]) {
    if (!svg.isConnected) {
      graficos.delete(svg)
      observador?.unobserve(svg)
    } else dibujar(svg)
  }
}

function escalaLinda(max: number): [number, number] {
  const r = max / 3
  const p = 10 ** Math.floor(Math.log10(r || 1))
  const m = r / p
  const paso = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p
  return [Math.ceil(max / paso) * paso || paso, paso]
}

const texto = (x: number, y: number, t: string, ancla = 'middle', extra: Record<string, string | number> = {}) =>
  s('text', { x, y, 'text-anchor': ancla, 'font-size': 11, class: 'eje', ...extra }, t)

function sinDatos(svg: SVGSVGElement, W: number, H: number, salida: HTMLElement) {
  vaciar(svg, s('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', 'font-size': 13, class: 'eje' }, SIN_DATOS))
  vaciar(salida)
}

function dibujar(svg: SVGSVGElement) {
  const g = graficos.get(svg)
  if (!g || !svg.isConnected) return
  const W = svg.clientWidth
  const H = svg.clientHeight
  if (!W || !H) return
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
  const L = 58
  const B = g.tipo === 'barras' && g.inclinadas ? 46 : 24
  const T = 10
  const R = 8

  if (g.tipo === 'linea') {
    const n = g.fechas.length
    const vals = g.series.map((se) => se.valores.map((v, i) => convertir(v, g.fechas[i] >= g.hoy ? null : g.fechas[i])))
    const todos = vals.flat().filter((v): v is number => v !== null)
    if (n < 2 || !todos.length) return sinDatos(svg, W, H, g.salida)
    const [tope, paso] = escalaLinda(Math.max(1, ...todos))
    const y = (v: number) => T + (H - T - B) * (1 - v / tope)
    const x = (i: number) => L + ((W - L - R) * i) / (n - 1)
    const hijos: SVGElement[] = []
    for (let v = 0; v <= tope + 1e-9; v += paso) {
      hijos.push(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grilla' }), texto(L - 8, y(v) + 4, eje(v), 'end'))
    }
    const cada = Math.ceil(n / Math.max(2, Math.floor((W - L) / 54)))
    const etiqueta = (i: number) => (g.fechas[i] >= g.hoy ? 'hoy' : mesCorto(g.fechas[i]))
    for (let i = n - 1; i >= 0; i -= cada) hijos.push(texto(x(i), H - 6, etiqueta(i)))
    vals.forEach((v, k) => {
      const se = g.series[k]
      // Un tramo por cada racha sin huecos («Sin datos» corta la línea).
      let tramo: string[] = []
      const cerrar = () => {
        if (tramo.length > 1)
          hijos.push(
            s('polyline', {
              fill: 'none', stroke: se.color, 'stroke-width': se.punteada ? 1.5 : 2.5, 'stroke-dasharray': se.punteada ? '5 4' : null,
              'stroke-linejoin': 'round', 'stroke-linecap': 'round', points: tramo.join(' '),
            }),
          )
        else if (tramo.length === 1) {
          const [cx, cy] = tramo[0].split(',')
          hijos.push(s('circle', { cx, cy, r: 2.5, fill: se.color }))
        }
        tramo = []
      }
      v.forEach((a, i) => (a === null ? cerrar() : tramo.push(`${x(i).toFixed(1)},${y(a).toFixed(1)}`)))
      cerrar()
    })
    const cursor = s('line', { y1: T, y2: H - B, class: 'cursor', opacity: 0 })
    hijos.push(cursor)
    vaciar(svg, ...hijos)
    const mostrar = (i: number) => {
      cursor.setAttribute('x1', String(x(i)))
      cursor.setAttribute('x2', String(x(i)))
      cursor.setAttribute('opacity', '0.5')
      const f = g.fechas[i]
      const partes: (Node | string)[] = [h('b', undefined, f >= g.hoy ? 'Hoy' : fecha(f)), h('br')]
      g.series.forEach((se, k) => {
        if (k) partes.push(' · ')
        const b = h('b', undefined, dinero(se.valores[i], false, f >= g.hoy ? null : f))
        b.style.color = se.color
        partes.push(`${se.nombre} `, b)
      })
      vaciar(g.salida, ...partes)
    }
    svg.onpointermove = svg.onpointerdown = (e) => {
      const r = svg.getBoundingClientRect()
      mostrar(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - L) / (W - L - R)) * (n - 1)))))
    }
    mostrar(n - 1)
    return
  }

  const n = g.barras.length
  const vals = g.barras.map((b) => b.partes.map((p) => convertir(p.valor, p.fecha) ?? 0))
  if (!n) return sinDatos(svg, W, H, g.salida)
  const [tope, paso] = escalaLinda(Math.max(1, ...vals.map((a) => a.reduce((x, v) => x + v, 0))))
  const y = (v: number) => T + (H - T - B) * (1 - v / tope)
  const hijos: SVGElement[] = []
  for (let v = 0; v <= tope + 1e-9; v += paso) {
    hijos.push(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grilla' }), texto(L - 8, y(v) + 4, eje(v), 'end'))
  }
  const gw = (W - L - R) / n
  const bw = Math.max(4, Math.min(28, gw * 0.6))
  const cada = g.inclinadas ? 1 : Math.ceil(n / Math.max(2, Math.floor((W - L) / 54)))
  g.barras.forEach((b, i) => {
    let acc = 0
    const cx = L + gw * i + gw / 2
    b.partes.forEach((p, k) => {
      const v = vals[i][k]
      if (!v) return
      hijos.push(s('rect', { x: cx - bw / 2, y: y(acc + v), width: bw, height: Math.max(0, y(acc) - y(acc + v)), fill: p.color }))
      acc += v
    })
    if (g.inclinadas) hijos.push(texto(cx + 3, H - B + 8, b.etiqueta, 'end', { transform: `rotate(-60 ${cx + 3} ${H - B + 8})`, 'font-size': 10 }))
    else if ((n - 1 - i) % cada === 0) hijos.push(texto(cx, H - 6, b.etiqueta))
    hijos.push(s('rect', { x: L + gw * i, y: 0, width: gw, height: H, fill: 'transparent' }))
  })
  vaciar(svg, ...hijos)
  const mostrar = (i: number) => {
    const b = g.barras[i]
    const partes: (Node | string)[] = [h('b', undefined, b.titulo), h('br')]
    if (!b.partes.length) partes.push(h('span', 'sub', '—'))
    b.partes.forEach((p, k) => {
      if (k) partes.push(' · ')
      if (!g.inclinadas) partes.push(`${p.nombre} `)
      partes.push(h('b', undefined, dinero(p.valor, false, p.fecha)))
    })
    vaciar(g.salida, ...partes)
  }
  svg.onpointerdown = svg.onpointermove = (e) => {
    const r = svg.getBoundingClientRect()
    mostrar(Math.max(0, Math.min(n - 1, Math.floor((e.clientX - r.left - L) / gw))))
  }
  vaciar(g.salida)
}

export interface Porcion {
  nombre: string
  valor: number
  color: string
}

/** Torta con lista de %; tot = 0 → «Sin datos». */
/** Gris de «Otros» en la torta por papel. */
export const GRIS_OTROS = '#9c9ca8'

/** Torta con su lista; `otros` (opcional) se despliega con «Ver todos» debajo de la lista. */
export function torta(caja: HTMLElement, datos: Porcion[], total: number, otros: Porcion[] = []) {
  if (!total) {
    vaciar(caja, h('p', 'cap', SIN_DATOS))
    return
  }
  const P = (r: number, a: number) => `${(66 + r * Math.cos(a)).toFixed(2)},${(66 + r * Math.sin(a)).toFixed(2)}`
  const partes: SVGElement[] = []
  if (datos.length === 1) partes.push(s('circle', { cx: 66, cy: 66, r: 52, fill: 'none', stroke: datos[0].color, 'stroke-width': 24 }))
  else {
    let a0 = -Math.PI / 2
    for (const d of datos) {
      const a1 = a0 + (d.valor / total) * Math.PI * 2
      const L = a1 - a0 > Math.PI ? 1 : 0
      partes.push(s('path', { d: `M${P(64, a0)} A64,64 0 ${L} 1 ${P(64, a1)} L${P(40, a1)} A40,40 0 ${L} 0 ${P(40, a0)} Z`, fill: d.color, class: 'porcion' }))
      a0 = a1
    }
  }
  const fila = (d: Porcion) => {
    const i = h('i')
    i.style.background = d.color
    return h('div', undefined, i, h('span', undefined, d.nombre), h('b', undefined, pct(d.valor / total, false)))
  }
  const lista = h('div', 'pl', ...datos.map(fila))
  if (otros.length) lista.append(h('details', 'ver-todos', h('summary', undefined, 'Ver todos'), ...otros.map(fila)))
  vaciar(caja, s('svg', { viewBox: '0 0 132 132', 'aria-hidden': 'true' }, ...partes), lista)
}
