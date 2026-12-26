// Pestaña Dividendos (especificación, 6.3).
import { dividendosEInvertido, ordenarPapeles, papelQueMasCobro, rendimiento12Meses, tablaDividendos, type ColumnaPapeles } from '../calculo/dividendos'
import { dividendos12Meses } from '../calculo/periodos'
import type { Modelo } from '../modelo'
import { insignia } from './cartera'
import { $, colorDe, h, kv, vaciar } from './dom'
import { prefs } from './estado'
import { convertir, dinero, dineroConvertido, fecha, nombreMes, pct, usd2 } from './formato'
import { barras, barrasConInvertido } from './graficos'
import { abrir, cerrar, encabezadoHoja } from './hoja'

let alCambiar: () => void = () => {}
let modelo: Modelo | null = null
/** Papel de «Por papel y año»; null hasta que se elige uno: el que más cobró, en dólares. */
let papelElegido: string | null = null

/** Suma en la moneda elegida: cada dividendo se pasa a pesos con el CCL de su fecha. */
function totalConvertido(m: Modelo, l: Modelo['dividendos']): number | null {
  let t = 0
  for (const d of l) {
    const v = convertir(d.montoUSD, d.fecha >= m.hoy ? null : d.fecha)
    if (v === null) return null
    t += v
  }
  return t
}

const rendimiento = (v: number | null) => (v === null ? '—' : pct(v, false))

const papelActual = (m: Modelo) => (papelElegido && m.dividendos.some((d) => d.ticker === papelElegido) ? papelElegido : papelQueMasCobro(m.movs))

/** «Total por año» (sin ticker) o «Por papel y año»: columnas de lo cobrado y línea «Invertido». */
function graficoPorAnio(m: Modelo, svg: string, lectura: string, ticker?: string) {
  const anios = dividendosEInvertido(m, ticker)
  const divs = m.dividendos.filter((d) => ticker === undefined || d.ticker === ticker)
  const delAnio = (y: string) => divs.filter((d) => d.fecha.startsWith(y))
  barrasConInvertido(
    $(svg) as unknown as SVGSVGElement,
    $(lectura),
    anios.map((a) => ({
      etiqueta: a.anio,
      titulo: a.anio,
      partes: delAnio(a.anio).map((d) => ({ nombre: 'Dividendos', color: '#7f5af0', valor: d.montoUSD, fecha: d.fecha >= m.hoy ? null : d.fecha })),
    })),
    anios.map((a) => ({ valor: a.invertido, fecha: a.cierre })),
    (i) => {
      const a = i === null ? anios[anios.length - 1] : anios[i]
      const l = i === null ? divs : delAnio(a.anio)
      return [
        h('b', undefined, i === null ? 'Todos los años' : a.anio),
        kv('Dividendos', l.length ? dineroConvertido(totalConvertido(m, l)) : '—'),
        kv(a.cierre === null ? 'Invertido hoy' : 'Invertido al 31/12', a.invertido === null ? '—' : dinero(a.invertido, false, a.cierre)),
        // Solo en «Total por año»; siempre en dólares (no cambia con u$s / $).
        ...(ticker === undefined ? [i === null ? kv('Rendimiento 12 meses', rendimiento(rendimiento12Meses(m))) : kv('Rendimiento', rendimiento(a.rendimiento))] : []),
      ]
    },
  )
}

/** Ventana para elegir el papel de «Por papel y año»: los que cobraron, de mayor a menor. */
export function elegirPapelDividendos(m: Modelo) {
  const actual = papelActual(m)
  const papeles = [...new Set(m.dividendos.map((d) => d.ticker))]
    .map((ticker) => ({ ticker, total: totalConvertido(m, m.dividendos.filter((d) => d.ticker === ticker)) }))
    .sort((a, b) => (b.total ?? 0) - (a.total ?? 0))
  abrir(
    'papel-dividendos',
    [
      encabezadoHoja('Papel'),
      h(
        'div',
        { class: 'espaciado', id: 'papeles-dividendos' },
        ...papeles.map(({ ticker, total }) => {
          const b = h(
            'button',
            { class: `card${ticker === actual ? ' on' : ''}`, type: 'button', 'data-ticker': ticker, 'aria-pressed': ticker === actual ? 'true' : 'false' },
            insignia(ticker),
            h('span', 'nm', h('b', undefined, m.catalogo.get(ticker)?.empresa ?? ticker)),
            h('span', 'am', h('b', undefined, dineroConvertido(total))),
          )
          b.addEventListener('click', () => {
            papelElegido = ticker
            cerrar()
            pintarPapelYAnio(modelo ?? m)
          })
          return b
        }),
      ),
    ],
    undefined,
    { mantenerScroll: true },
  )
}

function pintarPapelYAnio(m: Modelo) {
  const t = papelActual(m)
  $('div-papel-caja').hidden = t === null
  if (t !== null) vaciar($('div-papel'), insignia(t), h('span', 't', h('b', undefined, m.catalogo.get(t)?.empresa ?? t)), h('span', 'gt', '›'))
  graficoPorAnio(m, 'd-papel-anio', 'd-papel-anio-lectura', t ?? undefined)
}

export function pintarDividendos(m: Modelo) {
  modelo = m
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
  const totalConv = (l: typeof divs) => totalConvertido(m, l)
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

  // Total por año: solo con «Todos los años».
  $('d-total-anio').hidden = prefs.anio !== 'todos'
  graficoPorAnio(m, 'd-anios', 'd-anios-lectura')

  // Calendario del año o total por año.
  const cal = $('calendario')
  const delMes = $('d-mes')
  if (prefs.anio === 'todos') {
    $('cal-titulo').textContent = 'Por año'
    // Con el formato de «Dividendos por año» del detalle: monto · rendimiento.
    const rend = new Map(dividendosEInvertido(m).map((a) => [a.anio, a.rendimiento]))
    vaciar(
      cal,
      ...anios.map((y) =>
        h(
          'div',
          { class: 'mv', 'data-anio': y },
          h('span', undefined, y),
          h('span', 'r', h('b', undefined, dineroConvertido(totalConv(divs.filter((d) => d.fecha.startsWith(y)))), h('small', 'sub', ` · ${rendimiento(rend.get(y) ?? null)}`))),
        ),
      ),
    )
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

  // Tabla por papel (siempre todos los años), en el orden elegido.
  const filasPapel = [...new Set(divs.map((d) => d.ticker))].map((ticker) => {
    const p = m.ahora.posiciones.get(ticker)!
    const suyos = divs.filter((d) => d.ticker === ticker)
    const d12 = dividendos12Meses(m.movs, ticker, m.hoy)
    return {
      ticker,
      total: totalConv(suyos),
      meses: totalConv(suyos.filter((d) => dividendos12Meses([d], ticker, m.hoy) > 0)),
      rendimiento: p.abierta && d12 && p.costo ? d12 / p.costo : null,
    }
  })
  document.querySelectorAll<HTMLElement>('#tabla-div [data-orden-div]').forEach((b) => {
    const col = b.dataset.ordenDiv as ColumnaPapeles
    const activa = col === prefs.ordenDiv
    // La primera vez, papel de la A a la Z (ascendente) y las demás de mayor a menor (descendente).
    const asciende = (col === 'papel') !== prefs.ordenDivInvertido
    b.closest('th')!.setAttribute('aria-sort', activa ? (asciende ? 'ascending' : 'descending') : 'none')
    b.querySelector('.flecha')!.textContent = activa ? (asciende ? '↑' : '↓') : ''
  })
  vaciar(
    $('tabla-div-filas'),
    ...ordenarPapeles(filasPapel, prefs.ordenDiv, prefs.ordenDivInvertido).map((f) =>
      h(
        'tr',
        { 'data-ticker': f.ticker },
        h('td', undefined, f.ticker),
        h('td', undefined, dineroConvertido(f.total)),
        h('td', undefined, dineroConvertido(f.meses)),
        h('td', undefined, rendimiento(f.rendimiento)),
      ),
    ),
  )

  pintarPapelYAnio(m)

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
  $('tabla-div').addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-orden-div]')
    if (!b) return
    const col = b.dataset.ordenDiv as ColumnaPapeles
    prefs.ordenDivInvertido = prefs.ordenDiv === col && !prefs.ordenDivInvertido
    prefs.ordenDiv = col
    alCambiar()
  })
  $('div-papel').addEventListener('click', () => modelo && elegirPapelDividendos(modelo))
  $('calendario').addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-mes]')
    if (!b) return
    const i = +b.dataset.mes!
    prefs.mes = prefs.mes === i ? null : i
    alCambiar()
  })
}
