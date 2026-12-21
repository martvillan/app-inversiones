// Pestaña Análisis (especificación, 6.2).
import type { Posicion, Recorrido } from '../calculo/historia'
import { agregado, cierresAnuales, cierresDelPeriodo, resultadoPeriodo } from '../calculo/periodos'
import type { Modelo } from '../modelo'
import { $, colorDe, colorSector, h, kv, vaciar } from './dom'
import { filtros, prefs, type Periodo } from './estado'
import { clase, clasePct, dinero, mesLargo, pct } from './formato'
import { GRIS_OTROS, lineas, torta, type Porcion } from './graficos'
import { pintarMapa } from './mapa'

const PERIODOS: [Periodo, string][] = [['todo', 'Todo'], ['anio', 'Este año'], ['12', '12 meses'], ['6', '6 meses']]
const ESTADOS: ['' | 'act' | 'cer', string][] = [['', 'Todos'], ['act', 'Actuales'], ['cer', 'Vendidos']]

let modelo: Modelo | null = null
let alCambiar: () => void = () => {}

function chips(k: string, opciones: [string, string][], activo: (v: string) => boolean): HTMLButtonElement[] {
  return opciones.map(([v, n]) => h('button', { type: 'button', 'data-k': k, 'data-v': v, class: activo(v) ? 'on' : '' }, n))
}

function variosChips(k: 'sectores' | 'paises' | 'papeles', valores: string[], nombre: (v: string) => string = (v) => v) {
  const sel = filtros[k]
  return [
    h('button', { type: 'button', 'data-k': k, 'data-v': '', class: sel.length ? '' : 'on' }, 'Todos'),
    ...valores.map((v) => h('button', { type: 'button', 'data-k': k, 'data-v': v, class: sel.includes(v) ? 'on' : '' }, nombre(v))),
  ]
}

function pasa(m: Modelo): (p: Posicion) => boolean {
  return (p) => {
    const c = m.catalogo.get(p.ticker)
    if (!c) return false
    if (filtros.sectores.length && !filtros.sectores.includes(c.sector)) return false
    if (filtros.paises.length && !filtros.paises.includes(c.pais)) return false
    if (filtros.papeles.length && !filtros.papeles.includes(p.ticker)) return false
    if (filtros.estado) {
      // Actuales / vendidos: según la tenencia de hoy.
      const abierta = m.ahora.posiciones.get(p.ticker)?.abierta ?? false
      if ((filtros.estado === 'act') !== abierta) return false
    }
    return true
  }
}

function pintarFiltros(m: Modelo) {
  const tickers = [...m.ahora.posiciones.keys()]
  const unicos = (f: (t: string) => string) => [...new Set(tickers.map(f))].sort((a, b) => a.localeCompare(b, 'es'))
  vaciar($('f-periodo'), ...chips('periodo', PERIODOS, (v) => filtros.periodo === v))
  vaciar($('f-estado'), ...chips('estado', ESTADOS, (v) => filtros.estado === v))
  vaciar($('f-sector'), ...variosChips('sectores', unicos((t) => m.catalogo.get(t)!.sector)))
  vaciar($('f-pais'), ...variosChips('paises', unicos((t) => m.catalogo.get(t)!.pais)))
  vaciar($('f-papel'), ...variosChips('papeles', [...tickers].sort()))
  const partes = [PERIODOS.find((x) => x[0] === filtros.periodo)![1]]
  if (filtros.estado) partes.push(ESTADOS.find((x) => x[0] === filtros.estado)![1])
  partes.push(...filtros.sectores, ...filtros.paises, ...filtros.papeles)
  if (prefs.conDiv) partes.push('con dividendos')
  $('f-resumen').textContent = partes.join(' · ')
}

export function pintarAnalisis(m: Modelo) {
  modelo = m
  pintarFiltros(m)
  const filtro = pasa(m)
  const todos = m.cierres
  const ultimo = todos[todos.length - 1]
  const periodo = cierresDelPeriodo(todos, filtros.periodo, m.hoy)

  // Contra SPY
  const desde = filtros.periodo === 'todo' ? null : (periodo[0] ?? null)
  const r = ultimo ? resultadoPeriodo(desde, ultimo, filtro, false, prefs.conDiv) : null
  const q = ultimo ? resultadoPeriodo(desde, ultimo, filtro, true, prefs.conDiv) : null
  const dif = r && q ? r.resultado - q.resultado : null
  $('vs-periodo').textContent = PERIODOS.find((x) => x[0] === filtros.periodo)![1]
  const caja = (titulo: string, x: typeof r) =>
    h('div', undefined, h('span', 'lbl', titulo), h('b', clase(x?.resultado ?? null), dinero(x?.resultado ?? null, true)), h('i', clasePct(x?.porcentaje ?? null), x ? pct(x.porcentaje) : ''))
  vaciar($('vs'), caja('Tu cartera', r), caja('SPY', q))
  vaciar($('vs-dif'), kv('Diferencia', dinero(dif, true), clase(dif), 'espaciado'))

  // Evolución
  lineas($<HTMLElement>('evo') as unknown as SVGSVGElement, $('evo-lectura'), periodo.map((x) => x.fecha), m.hoy, [
    { nombre: 'Tu cartera', color: '#7f5af0', valores: periodo.map((x) => agregado(x, filtro, 'valor')) },
    { nombre: 'SPY', color: '#14b8a6', valores: periodo.map((x) => agregado(x, filtro, 'spyValor')) },
    { nombre: 'Invertido', color: '#9c9ca8', punteada: true, valores: periodo.map((x) => agregado(x, filtro, 'costo')) },
  ])

  // Resultado por período
  document.querySelectorAll<HTMLButtonElement>('#cierre-seg button').forEach((b) => b.classList.toggle('on', b.dataset.v === prefs.cierre))
  const lista: Recorrido[] = prefs.cierre === 'a' ? cierresAnuales(todos, m.hoy) : todos
  const inicio = filtros.periodo === 'todo' ? '' : (periodo[0]?.fecha ?? '')
  const filas = lista.filter((x) => x.fecha > inicio)
  const tabla = $('tabla-cierres')
  vaciar(
    tabla,
    h('tr', undefined, h('th', undefined, prefs.cierre === 'a' ? 'Año' : 'Mes'), h('th', undefined, 'Valor'), h('th', undefined, 'Resultado'), h('th', undefined, '%'), h('th', undefined, 'SPY')),
    ...[...filas].reverse().map((x) => {
      const i = lista.indexOf(x)
      const a = i > 0 ? lista[i - 1] : null
      const rr = resultadoPeriodo(a, x, filtro, false, prefs.conDiv)
      const qq = resultadoPeriodo(a, x, filtro, true, prefs.conDiv)
      const enCurso = x.fecha === m.hoy
      const etiqueta = prefs.cierre === 'a' ? x.fecha.slice(0, 4) : mesLargo(x.fecha)
      const fecha = enCurso ? null : x.fecha
      return h(
        'tr',
        undefined,
        h('td', undefined, etiqueta),
        h('td', undefined, dinero(agregado(x, filtro, 'valor'), false, fecha)),
        h('td', clase(rr?.resultado ?? null), dinero(rr?.resultado ?? null, true, fecha)),
        h('td', clasePct(rr?.porcentaje ?? null), h('b', undefined, pct(rr?.porcentaje ?? null))),
        h('td', clasePct(qq?.porcentaje ?? null), pct(qq?.porcentaje ?? null)),
      )
    }),
  )

  // Tortas y mapa: lo que se tiene hoy.
  const act = [...m.ahora.posiciones.values()].filter((p) => p.abierta && filtro(p) && p.valor !== null)
  const total = act.reduce((a, p) => a + p.valor!, 0)
  const agrupar = (clave: (p: Posicion) => string, color: (n: string) => string): Porcion[] => {
    const g = new Map<string, number>()
    for (const p of act) g.set(clave(p), (g.get(clave(p)) ?? 0) + p.valor!)
    return [...g].sort((a, b) => b[1] - a[1]).map(([nombre, valor]) => ({ nombre, valor, color: color(nombre) }))
  }
  torta($('torta-sector'), agrupar((p) => m.catalogo.get(p.ticker)!.sector, colorSector), total)
  const porPapel = agrupar((p) => p.ticker, (t) => colorDe(t))
  const resto = porPapel.slice(9)
  torta(
    $('torta-papel'),
    resto.length ? [...porPapel.slice(0, 9), { nombre: `Otros (${resto.length})`, valor: resto.reduce((a, x) => a + x.valor, 0), color: GRIS_OTROS }] : porPapel,
    total,
    resto.map((x) => ({ ...x, color: GRIS_OTROS })),
  )
  pintarMapa($('mapa') as unknown as SVGSVGElement, $('mapa-lista'), agrupar((p) => m.catalogo.get(p.ticker)!.pais, () => ''), total)
}

export function iniciarAnalisis(cambio: () => void) {
  alCambiar = cambio
  $('filtros').addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('.chips [data-k]')
    if (!b || !modelo) return
    const k = b.dataset.k!
    const v = b.dataset.v ?? ''
    if (k === 'periodo') filtros.periodo = v as Periodo
    else if (k === 'estado') filtros.estado = v as '' | 'act' | 'cer'
    else {
      const lista = filtros[k as 'sectores' | 'paises' | 'papeles']
      if (!v) lista.length = 0
      else {
        const i = lista.indexOf(v)
        if (i >= 0) lista.splice(i, 1)
        else lista.push(v)
      }
    }
    pintarAnalisis(modelo)
  })
  $('cierre-seg').addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-v]')
    if (!b) return
    prefs.cierre = b.dataset.v as 'm' | 'a'
    alCambiar()
  })
}

