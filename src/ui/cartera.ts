// Pestaña Cartera, detalle de un papel y lista de ventas (especificación, 6.1).
import { resultadoPapel, resultadoSPY, type Posicion } from '../calculo/historia'
import { dividendosPorAnio } from '../calculo/dividendos'
import { dividendos12Meses, totalesCartera } from '../calculo/periodos'
import type { Modelo } from '../modelo'
import { $, colorDe, h, kv, s, vaciar } from './dom'
import { prefs } from './estado'
import { clase, dinero, fecha, numero, pct, pesos, usd2 } from './formato'
import { lineas } from './graficos'
import { abrir, encabezadoHoja, reponerScroll } from './hoja'

export function insignia(t: string): HTMLSpanElement {
  const e = h('span', 'tk', t)
  e.style.background = colorDe(t)
  return e
}

const nombre = (m: Modelo, t: string) => m.catalogo.get(t)?.empresa ?? t

/** Cartera incluye siempre los dividendos; la tilde «Con dividendos» es solo de Análisis. */
const CON_DIV = true

/** Papeles abiertos en el orden elegido para la lista de Cartera (A-Z, Tamaño o Resultado). */
function ordenadas(act: Posicion[], orden = prefs.orden): Posicion[] {
  const rp = (p: Posicion) => resultadoPapel(p, CON_DIV)
  const cmp =
    orden === 'az'
      ? (a: Posicion, b: Posicion) => a.ticker.localeCompare(b.ticker, 'en')
      : orden === 'tamano'
        ? (a: Posicion, b: Posicion) => (b.valor ?? -Infinity) - (a.valor ?? -Infinity)
        : (a: Posicion, b: Posicion) => (rp(b) ?? -Infinity) / (b.costo || 1) - (rp(a) ?? -Infinity) / (a.costo || 1)
  return [...act].sort(cmp)
}

/** Tickers de la lista de Cartera, en el mismo orden: el detalle pasa de uno a otro con este orden. */
export function ordenPapeles(m: Modelo, orden = prefs.orden): string[] {
  return ordenadas([...m.ahora.posiciones.values()].filter((p) => p.abierta), orden).map((p) => p.ticker)
}

export function pintarCartera(m: Modelo) {
  const todas = [...m.ahora.posiciones.values()]
  const act = todas.filter((p) => p.abierta)
  const t = totalesCartera(m.ahora, CON_DIV)
  $('t-valor').textContent = dinero(t.valor)
  const r = h(
    'div',
    'kv main',
    h('span', undefined, 'Resultado'),
    h('b', clase(t.resultado), t.resultado === null ? dinero(null) : `${dinero(t.resultado, true)} · ${pct(t.porcentaje)}`),
  )
  const ventas = h('button', { class: 'kv go', type: 'button', id: 'ver-ventas' }, h('span', undefined, 'Ventas'), h('b', clase(t.ventas), dinero(t.ventas, true)))
  ventas.addEventListener('click', () => listaVentas(m))
  const faltan = t.sinPrecio.length
    ? h('p', { class: 'aviso', id: 'sin-precio' }, `Sin precio: ${t.sinPrecio.join(', ')} (${t.sinPrecio.length === 1 ? 'no incluido' : 'no incluidos'} en el total).`)
    : null
  vaciar(
    $('t-resultado'),
    faltan,
    r,
    kv('Cartera', dinero(t.cartera, true), clase(t.cartera)),
    ventas,
    kv('Dividendos', dinero(t.dividendos, true), clase(t.dividendos)),
  )

  document.querySelectorAll<HTMLButtonElement>('#orden button').forEach((b) => b.classList.toggle('on', b.dataset.orden === prefs.orden))
  const rp = (p: Posicion) => resultadoPapel(p, CON_DIV)
  $('n-papeles').textContent = String(act.length)
  const lista = $('lista-papeles')
  vaciar(
    lista,
    ...ordenadas(act).map((p) => {
      const res = rp(p)
      const peso = p.valor !== null && Number.isFinite(p.valor) && t.valor ? pct(p.valor / t.valor, false) : '—'
      return h(
        'button',
        { class: 'card', type: 'button', 'data-ticker': p.ticker },
        insignia(p.ticker),
        h('span', 'nm', h('b', undefined, nombre(m, p.ticker)), h('small', undefined, `${peso} cartera`)),
        h('span', 'am', h('b', undefined, dinero(p.valor)), h('small', clase(res), res === null ? dinero(null) : `${dinero(res, true)} · ${pct(p.costo ? res / p.costo : null)}`)),
      )
    }),
  )
  if (!act.length) lista.append(h('p', 'cap vacio', 'Sin datos'))
}

/**
 * Detalle de un papel. Con `entrada`, viene de deslizar desde el papel
 * anterior o siguiente: el contenido entra desde ese costado.
 */
export function detalle(m: Modelo, t: string, entrada?: 'siguiente' | 'anterior') {
  const p = m.ahora.posiciones.get(t)
  const c = m.catalogo.get(t)
  if (!p || !c) return
  const precio = m.precioHoy(t)
  const ratio = c.ratio
  const acciones = ratio ? p.cantidad / ratio : null
  const d12 = dividendos12Meses(m.movs, t, m.hoy)
  const r = resultadoPapel(p, CON_DIV)
  const sr = resultadoSPY(p, CON_DIV)
  const dif = r === null || sr === null ? null : r - sr

  const svg = s('svg', { class: 'ch ch-detalle', role: 'img', 'aria-label': `Valor de ${c.empresa} y de SPY en el tiempo` }) as SVGSVGElement
  const salida = h('div', 'readout')
  const leyenda = h('div', 'legend', ley('var(--accent)', 'acento', c.empresa), ley('', 'spy', 'SPY'), ley('', 'gris', 'Invertido'))

  const movimientos = [...p.movimientos].reverse().map((mv) => {
    if (mv.operacion === 'Dividendo')
      return h('div', 'mv', h('span', undefined, 'Dividendo', h('small', undefined, fecha(mv.fecha))), h('span', 'r up', `+${usd2(mv.montoUSD)}`))
    const esRatio = mv.operacion === 'Compra' && (mv.ratio || !mv.montoARS)
    const titulo = mv.operacion === 'Venta' ? 'Venta' : esRatio ? 'Split o cambio de ratio' : 'Compra'
    const derecha = esRatio
      ? h('span', 'r', `${mv.cantidad < 0 ? '−' : '+'}${numero(Math.abs(mv.cantidad), 6)} CEDEARs`, h('small', undefined, mv.comisionARS ? `Comisión ${pesos(mv.comisionARS)}` : 'Sin costo'))
      : h('span', 'r', `${mv.operacion === 'Venta' ? '−' : '+'}${numero(mv.cantidad, 6)} CEDEARs`, h('small', undefined, `${pesos(mv.montoARS)} · CCL ${pesos(mv.ccl)}`))
    return h('div', 'mv', h('span', undefined, titulo, h('small', undefined, fecha(mv.fecha))), derecha)
  })

  abrir(
    `detalle-${t}`,
    [
      encabezadoHoja(c.empresa, `${c.sector} · ${c.pais}`, insignia(t)),
      h('div', 'sec', 'Posición'),
      kv('CEDEARs', numero(p.cantidad, 6)),
      kv('Acciones', acciones === null ? 'Sin datos' : numero(acciones, 2)),
      kv('Valor', dinero(p.valor)),
      h('div', 'sec', 'Precios'),
      kv('Precio promedio', usd2(acciones ? p.costo / acciones : null)),
      kv('Precio actual', usd2(precio)),
      kv('Precio del CEDEAR', pesos(precio !== null && ratio && m.cclHoy ? (precio / ratio) * m.cclHoy : null)),
      kv('Ratio', ratio === null ? 'Sin datos' : numero(ratio, 4)),
      h('div', 'sec', 'Resultado y dividendos'),
      kv('Resultado', r === null ? dinero(null) : `${dinero(r, true)} · ${pct(p.costo ? r / p.costo : null)}`, clase(r)),
      kv('Dividendos cobrados', dinero(p.dividendos)),
      kv('Rendimiento por dividendos', d12 && p.costo ? pct(d12 / p.costo, false) : '—'),
      ...seccionDividendosPorAnio(m, t),
      h('div', 'sec', 'Contra SPY'),
      kv(c.empresa, dinero(r, true), clase(r)),
      kv('SPY', dinero(sr, true), clase(sr)),
      kv('Diferencia', dinero(dif, true), clase(dif)),
      svg,
      leyenda,
      salida,
      h('div', 'sec', 'Movimientos'),
      h('div', undefined, ...movimientos),
    ],
    undefined,
    { mantenerScroll: !!entrada }, // al deslizar, a la misma altura; desde la lista, arriba
  )
  const dinamica = $('hoja-dinamica')
  dinamica.classList.remove('entra-der', 'entra-izq')
  if (entrada) {
    void dinamica.offsetWidth // reinicia la animación si se desliza seguido
    dinamica.classList.add(entrada === 'siguiente' ? 'entra-der' : 'entra-izq')
  }
  const puntos = m.cierres.filter((x) => x.posiciones.has(t))
  lineas(svg, salida, puntos.map((x) => x.fecha), m.hoy, [
    { nombre: c.empresa, color: '#7f5af0', valores: puntos.map((x) => x.posiciones.get(t)!.valor) },
    { nombre: 'SPY', color: '#14b8a6', valores: puntos.map((x) => x.posiciones.get(t)!.spyValor) },
    { nombre: 'Invertido', color: '#9c9ca8', punteada: true, valores: puntos.map((x) => x.posiciones.get(t)!.costo) },
  ])
  // El gráfico agrega su lectura: la altura pedida se repone con el contenido completo.
  if (entrada) reponerScroll()
}

/** Ítem de leyenda; el color va por clase (sin style="…"). */
export function ley(_color: string, claseColor: string, texto: string, cuadrado = false) {
  return h('span', undefined, h('i', `${claseColor}${cuadrado ? ' sq' : ''}`), texto)
}

export function listaVentas(m: Modelo) {
  const ventas = [...m.ahora.ventas].reverse()
  const total = ventas.reduce((a, v) => a + v.resultado, 0)
  abrir('ventas', [
    encabezadoHoja('Ventas'),
    h(
      'div',
      'lista-ventas',
      ...ventas.map((v) =>
        h(
          'div',
          'mv',
          h('span', undefined, nombre(m, v.ticker), h('small', undefined, `${fecha(v.fecha)} · ${numero(v.cantidad, 6)} CEDEARs`)),
          h('span', `r ${clase(v.resultado)}`, dinero(v.resultado, true, v.fecha)),
        ),
      ),
      ventas.length ? null : h('p', 'cap', 'Sin datos'),
    ),
    kv('Total', dinero(total, true), clase(total), 'main'),
  ])
}

/** Detalle: «Dividendos por año», los años más recientes arriba (u$s). */
function seccionDividendosPorAnio(m: Modelo, t: string) {
  const anios = dividendosPorAnio(m, t)
  if (!anios.length) return []
  return [
    h('div', 'sec', 'Dividendos por año'),
    h(
      'div',
      { id: 'div-anios' },
      ...anios.map((a) =>
        h('div', { class: 'kv', 'data-anio': a.anio }, h('span', undefined, a.anio === m.hoy.slice(0, 4) ? `${a.anio} (en curso)` : a.anio), h('b', undefined, usd2(a.usd), h('small', 'sub', ` · ${a.rendimiento === null ? '—' : pct(a.rendimiento, false)}`))),
      ),
    ),
    h('p', 'cap', 'Rendimiento: dividendos del año ÷ costo de la posición al cierre de ese año (en el año en curso, el costo actual).'),
  ]
}
