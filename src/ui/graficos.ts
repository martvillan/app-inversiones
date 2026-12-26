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
  /** Un valor por columna; null corta la línea. */
  linea: PuntoLinea[] | null
  /** Lo que se lee debajo: de una columna, o sin selección (null). */
  lectura: (i: number | null) => Node[]
  /** Etiqueta de la columna en una posición de la pantalla (la pone dibujar). */
  columnaEn: ((clientX: number, limitar: boolean) => string | null) | null
}
export interface PuntoLinea {
  valor: number | null
  fecha: string | null
}

/** Gris de «Invertido», como en los gráficos de líneas. */
const GRIS_INVERTIDO = '#9c9ca8'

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
  registrar(svg, { tipo: 'barras', salida, barras: b, inclinadas, linea: null, lectura: lecturaTramos(b), columnaEn: null })
/** Columnas con la línea «Invertido», que tiene su propia escala a la derecha. */
export const barrasConInvertido = (svg: SVGSVGElement, salida: HTMLElement, b: Barra[], linea: PuntoLinea[], lectura: (i: number | null) => Node[]) =>
  registrar(svg, { tipo: 'barras', salida, barras: b, inclinadas: false, linea, lectura, columnaEn: null })

/** Vuelve a dibujar todos (p. ej. al cambiar u$s / $). */
export function redibujar() {
  for (const svg of [...graficos.keys()]) {
    if (!svg.isConnected) {
      graficos.delete(svg)
      observador?.unobserve(svg)
    } else dibujar(svg)
  }
}

/** El menor paso «redondo» (1, 2 o 5 × 10ⁿ) que no es menor que r. */
function pasoLindo(r: number): number {
  const p = 10 ** Math.floor(Math.log10(r || 1))
  const m = r / p
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p
}

function escalaLinda(max: number): [number, number] {
  const paso = pasoLindo(max / 3)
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
  if (!g.barras.some((b) => b.etiqueta === seleccion.get(svg))) seleccion.delete(svg)
  g.columnaEn = null
  if (!n) {
    g.salida.style.minHeight = ''
    return sinDatos(svg, W, H, g.salida)
  }
  const vals = g.barras.map((b) => b.partes.map((p) => convertir(p.valor, p.fecha) ?? 0))
  const linea = g.linea?.map((p) => convertir(p.valor, p.fecha)) ?? []
  const puntos = linea.filter((v): v is number => v !== null)
  const [tope, paso] = escalaLinda(Math.max(1, ...vals.map((a) => a.reduce((x, v) => x + v, 0))))
  const y = (v: number) => T + (H - T - B) * (1 - v / tope)
  // La línea tiene su propia escala, a la derecha, con las mismas marcas que la izquierda.
  const marcas = Math.round(tope / paso)
  const pasoD = Math.max(1, pasoLindo(Math.max(1, ...puntos) / marcas))
  const yD = (v: number) => y((v / (pasoD * marcas)) * tope)
  const RD = puntos.length ? 66 : R
  const hijos: SVGElement[] = []
  for (let i = 0; i <= marcas; i++) {
    const v = i * paso
    hijos.push(s('line', { x1: L, x2: W - RD, y1: y(v), y2: y(v), class: 'grilla' }), texto(L - 8, y(v) + 4, eje(v), 'end'))
    if (puntos.length) hijos.push(texto(W - RD + 8, y(v) + 4, eje(i * pasoD), 'start'))
  }
  const gw = (W - L - RD) / n
  const bw = Math.max(4, Math.min(28, gw * 0.6))
  const centro = (i: number) => L + gw * i + gw / 2
  const cada = g.inclinadas ? 1 : Math.ceil(n / Math.max(2, Math.floor((W - L - RD) / 44)))
  g.barras.forEach((b, i) => {
    let acc = 0
    const cx = centro(i)
    const tramo = (v: number, color: string) => {
      if (!v) return
      hijos.push(s('rect', { x: cx - bw / 2, y: y(acc + v), width: bw, height: Math.max(0, y(acc) - y(acc + v)), fill: color, 'data-columna': b.etiqueta }))
      acc += v
    }
    // Con línea, una sola columna por año; si no, un tramo por dividendo.
    if (g.linea) tramo(vals[i].reduce((a, v) => a + v, 0), b.partes[0]?.color ?? '')
    else b.partes.forEach((p, k) => tramo(vals[i][k], p.color))
    if (g.inclinadas) hijos.push(texto(cx + 3, H - B + 8, b.etiqueta, 'end', { transform: `rotate(-60 ${cx + 3} ${H - B + 8})`, 'font-size': 10 }))
    else if ((n - 1 - i) % cada === 0) hijos.push(texto(cx, H - 6, b.etiqueta))
  })
  // Línea punteada con borde del color de la tarjeta, para que se distinga sobre las columnas.
  const tramos: string[][] = [[]]
  linea.forEach((v, i) => (v === null ? tramos.push([]) : tramos[tramos.length - 1].push(`${centro(i).toFixed(1)},${yD(v).toFixed(1)}`)))
  for (const t of tramos.filter((t) => t.length > 1)) {
    const forma = { fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round', points: t.join(' ') }
    hijos.push(s('polyline', { ...forma, class: 'borde', 'stroke-width': 5.5 }), s('polyline', { ...forma, class: 'invertido', stroke: GRIS_INVERTIDO, 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }))
  }
  linea.forEach((v, i) => v !== null && hijos.push(s('circle', { cx: centro(i), cy: yD(v), r: 4, fill: GRIS_INVERTIDO, class: 'borde', 'stroke-width': 2 })))
  vaciar(svg, ...hijos)

  g.columnaEn = (clientX, limitar) => {
    const i = Math.floor((clientX - svg.getBoundingClientRect().left - L) / gw)
    if (!limitar && (i < 0 || i >= n)) return null
    return g.barras[Math.max(0, Math.min(n - 1, i))].etiqueta
  }
  // Se reserva el alto de la lectura más larga: la tarjeta no salta al elegir o quitar.
  g.salida.style.minHeight = ''
  let alto = 0
  for (let i = -1; i < n; i++) {
    vaciar(g.salida, ...g.lectura(i < 0 ? null : i))
    alto = Math.max(alto, g.salida.getBoundingClientRect().height)
  }
  if (alto) g.salida.style.minHeight = `${Math.ceil(alto)}px`
  mostrarSeleccion(svg, g)
}

/** Lectura de una columna con un monto por tramo; sin selección, nada. */
const lecturaTramos = (barras: Barra[]) => (i: number | null): Node[] => {
  if (i === null) return []
  const partes: Node[] = [h('b', undefined, barras[i].titulo), h('br')]
  barras[i].partes.forEach((p, k) => {
    if (k) partes.push(document.createTextNode(' · '))
    partes.push(h('b', undefined, dinero(p.valor, false, p.fecha)))
  })
  return partes
}

/** Columna elegida de cada gráfico de columnas (por etiqueta: se conserva al volver a dibujar). */
const seleccion = new Map<SVGSVGElement, string>()

/** Destaca la columna elegida (atenúa las demás) y muestra su lectura, o la del total. */
function mostrarSeleccion(svg: SVGSVGElement, g: Barras) {
  const sel = seleccion.get(svg)
  const i = g.barras.findIndex((b) => b.etiqueta === sel)
  svg.querySelectorAll('[data-columna]').forEach((c) => c.setAttribute('opacity', sel === undefined || c.getAttribute('data-columna') === sel ? '1' : '0.35'))
  vaciar(g.salida, ...g.lectura(i < 0 ? null : i))
}

function elegir(svg: SVGSVGElement, columna: string | null) {
  const g = graficos.get(svg)
  if (g?.tipo !== 'barras' || (seleccion.get(svg) ?? null) === columna) return
  if (columna === null) seleccion.delete(svg)
  else seleccion.set(svg, columna)
  if (g.barras.length) mostrarSeleccion(svg, g)
}

/** Recorrido mínimo (px) para que un toque pase a ser un arrastre. */
const ARRASTRE = 10

/**
 * Elegir y quitar columnas. Un toque elige; tocar la misma o fuera del
 * gráfico (salvo u$s / $) vuelve al total. Arrastrar de costado va cambiando
 * la elegida y, al soltar, la última queda. Desplazar la pantalla no hace nada.
 */
function iniciarSeleccion() {
  let gesto: { svg: SVGSVGElement; id: number; x: number; y: number; modo: '' | 'arrastre' | 'otro' } | null = null
  /** El último gesto se movió: el clic que llega al soltar no cuenta. */
  let movido = false
  const barrasEn = (e: Event) => e.composedPath().find((x): x is SVGSVGElement => graficos.get(x as SVGSVGElement)?.tipo === 'barras')

  document.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return
    movido = false
    const svg = barrasEn(e)
    gesto = svg && e.button === 0 ? { svg, id: e.pointerId, x: e.clientX, y: e.clientY, modo: '' } : null
  })
  document.addEventListener('pointermove', (e) => {
    if (!gesto || e.pointerId !== gesto.id) return
    if (!gesto.modo) {
      const dx = Math.abs(e.clientX - gesto.x)
      const dy = Math.abs(e.clientY - gesto.y)
      if (Math.max(dx, dy) <= ARRASTRE) return
      gesto.modo = dx > dy ? 'arrastre' : 'otro'
      movido = true
      // Sigue recibiendo el movimiento aunque salga del gráfico.
      if (gesto.modo === 'arrastre') gesto.svg.setPointerCapture(e.pointerId)
    }
    const g = graficos.get(gesto.svg)
    if (gesto.modo === 'arrastre' && g?.tipo === 'barras' && g.columnaEn) elegir(gesto.svg, g.columnaEn(e.clientX, true))
  })
  for (const fin of ['pointerup', 'pointercancel'] as const) document.addEventListener(fin, () => (gesto = null))

  document.addEventListener('click', (e) => {
    // detail = 0: con el teclado, no viene de soltar un arrastre.
    if (movido && e.detail > 0) {
      movido = false
      return
    }
    const camino = e.composedPath()
    if (camino.some((x) => (x as Element).id === 'moneda')) return
    const tocado = barrasEn(e)
    for (const svg of [...seleccion.keys()]) if (svg !== tocado) elegir(svg, null)
    const g = tocado && graficos.get(tocado)
    if (!tocado || g?.tipo !== 'barras') return
    const columna = g.columnaEn?.(e.clientX, false) ?? null
    if (columna !== null) elegir(tocado, seleccion.get(tocado) === columna ? null : columna)
  })
}
if (typeof document !== 'undefined') iniciarSeleccion()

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
