// Pestaña Dividendos (especificación, 6.3).
import { tablaDividendos } from '../calculo/dividendos'
import { dividendos12Meses } from '../calculo/periodos'
import type { Modelo } from '../modelo'
import { $, colorDe, h, vaciar } from './dom'
import { prefs } from './estado'
import { convertir, dinero, dineroConvertido, fecha, nombreMes, pct, usd2 } from './formato'
import { barras } from './graficos'

let alCambiar: () => void = () => {}

export function pintarDividendos(m: Modelo) {
  const divs = m.dividendos
  const anios = [...new Set(divs.map((d) => d.fecha.slice(0, 4)))].sort()
  if (prefs.anio !== 'todos' && !anios.includes(prefs.anio)) prefs.anio = 'todos'
  vaciar(
    $('anios'),
    ...[['todos', 'Todos los años'], ...anios.map((y) => [y, y])].map(([v, n]) =>
      h('button', { type: 'button', 'data-anio': v, class: prefs.anio === v ? 'on' : '' }, n),
    ),
  )
  const lista = divs.filter((d) => prefs.anio === 'todos' || d.fecha.startsWith(prefs.anio))
  // Cada dividendo se pasa a pesos con el CCL de su fecha.
  const totalConv = (l: typeof divs) => {
    let t = 0
    for (const d of l) {
      const v = convertir(d.montoUSD, d.fecha >= m.hoy ? null : d.fecha)
      if (v === null) return null
      t += v
    }
    return t
  }
  const tot = totalConv(lista)
  $('d-total').textContent = `Total ${dineroConvertido(tot)}`

  // Barras: acumulado por papel, de mayor a menor.
  const porPapel = new Map<string, typeof divs>()
  for (const d of lista) porPapel.set(d.ticker, [...(porPapel.get(d.ticker) ?? []), d])
  const usd = (l: typeof divs) => l.reduce((a, d) => a + d.montoUSD, 0)
  const tickers = [...porPapel.keys()].sort((a, b) => (totalConv(porPapel.get(b)!) ?? 0) - (totalConv(porPapel.get(a)!) ?? 0))
  barras(
    $('d-barras') as unknown as SVGSVGElement,
    $('d-lectura'),
    tickers.map((t) => ({
      etiqueta: t,
      titulo: m.catalogo.get(t)?.empresa ?? t,
      // Un tramo por dividendo: cada uno con el CCL de su fecha.
      partes: porPapel.get(t)!.map((d) => ({ nombre: t, color: colorDe(t), valor: d.montoUSD, fecha: d.fecha >= m.hoy ? null : d.fecha })),
    })),
    true,
  )

  // Calendario del año o total por año.
  const cal = $('calendario')
  const delMes = $('d-mes')
  if (prefs.anio === 'todos') {
    $('cal-titulo').textContent = 'Por año'
    vaciar(cal, ...anios.map((y) => h('div', 'mv', h('span', undefined, y), h('span', 'r', h('b', undefined, dineroConvertido(totalConv(divs.filter((d) => d.fecha.startsWith(y)))))))))
    if (!anios.length) cal.append(h('p', 'cap', 'Sin datos'))
    vaciar(delMes)
  } else {
    $('cal-titulo').textContent = `Calendario ${prefs.anio}`
    const mesDe = (d: (typeof divs)[number]) => +d.fecha.slice(5, 7) - 1
    const max = Math.max(1, ...Array.from({ length: 12 }, (_, i) => usd(lista.filter((d) => mesDe(d) === i))))
    const meses = h('div', 'months')
    for (let i = 0; i < 12; i++) {
      const l = lista.filter((d) => mesDe(d) === i)
      const v = usd(l)
      const b = h('button', { type: 'button', class: `mo${prefs.mes === i ? ' on' : ''}`, 'data-mes': i, disabled: !v }, h('small', undefined, nombreMes(i)), h('b', undefined, v ? dineroConvertido(totalConv(l)) : '—'))
      if (v) b.style.background = `color-mix(in srgb, var(--goal) ${Math.round(12 + (28 * v) / max)}%, var(--slot))`
      meses.append(b)
    }
    vaciar(cal, meses)
    const sel = prefs.mes === null ? [] : lista.filter((d) => mesDe(d) === prefs.mes)
    vaciar(
      delMes,
      ...sel.map((d) =>
        h('div', 'mv', h('span', undefined, m.catalogo.get(d.ticker)?.empresa ?? d.ticker, h('small', undefined, fecha(d.fecha))), h('span', 'r up', `+${dinero(d.montoUSD, false, d.fecha >= m.hoy ? null : d.fecha)}`)),
      ),
    )
  }

  // Tabla por papel (siempre todos los años).
  const todos = [...new Set(divs.map((d) => d.ticker))].sort((a, b) => (m.ahora.posiciones.get(b)?.dividendos ?? 0) - (m.ahora.posiciones.get(a)?.dividendos ?? 0))
  vaciar(
    $('tabla-div'),
    h('tr', undefined, h('th', undefined, 'Papel'), h('th', undefined, 'Total'), h('th', undefined, '12 meses'), h('th', undefined, 'Rendimiento')),
    ...todos.map((t) => {
      const p = m.ahora.posiciones.get(t)!
      const d12 = dividendos12Meses(m.movs, t, m.hoy)
      return h(
        'tr',
        undefined,
        h('td', undefined, t),
        h('td', undefined, dineroConvertido(totalConv(divs.filter((d) => d.ticker === t)))),
        h('td', undefined, dineroConvertido(totalConv(divs.filter((d) => d.ticker === t && dividendos12Meses([d], t, m.hoy) > 0)))),
        h('td', undefined, p.abierta && d12 && p.costo ? pct(d12 / p.costo, false) : '—'),
      )
    }),
  )

  // Por año: papeles en filas (también vendidos), años en columnas (u$s), con la fila de totales.
  const tabla = tablaDividendos(m.movs)
  const celda = (v: number | undefined) => h('td', undefined, v ? usd2(v) : '—')
  vaciar(
    $('tabla-div-anios'),
    h('tr', undefined, h('th', undefined, 'Papel'), ...tabla.anios.map((y) => h('th', undefined, y)), h('th', undefined, 'Total')),
    ...tabla.filas.map((f) =>
      h('tr', { 'data-ticker': f.ticker, class: m.ahora.posiciones.get(f.ticker)?.abierta ? undefined : 'vendido' }, h('td', undefined, f.ticker), ...tabla.anios.map((y) => celda(f.porAnio.get(y))), h('td', undefined, h('b', undefined, usd2(f.total)))),
    ),
    tabla.filas.length ? h('tr', 'totales', h('td', undefined, 'Total'), ...tabla.anios.map((y) => h('td', undefined, usd2(tabla.totales.get(y)!))), h('td', undefined, usd2(tabla.total))) : null,
  )
  $('div-anios-vacio').hidden = !!tabla.filas.length
}

export function iniciarDividendos(cambio: () => void) {
  alCambiar = cambio
  $('anios').addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-anio]')
    if (!b) return
    prefs.anio = b.dataset.anio!
    prefs.mes = null
    alCambiar()
  })
  $('calendario').addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-mes]')
    if (!b) return
    const i = +b.dataset.mes!
    prefs.mes = prefs.mes === i ? null : i
    alCambiar()
  })
}
