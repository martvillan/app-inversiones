// Carga y edición de movimientos (docs/prototipo-carga.html): el formulario
// (Compra, Venta, Dividendo y Ratio) y la lista de Ajustes › Movimientos.
// Las reglas están en src/datos/movimientos.ts; guardar lo hace main.ts con
// el guardado seguro.
import { splitImplicito, textoSplit } from '../calculo/ratios'
import { comisionDe, leerNumeroForm, ratioAntesDe, nuevoId, numeroForm, tenenciaEn, validar, type Borrador, type Campo, type ContextoCarga, type Mensaje } from '../datos/movimientos'
import type { MovApp, OperacionApp } from '../datos/tablas'
import { $, h, normalizarTexto, vaciar, type Hijo } from './dom'
import { atras, cerrar, encabezadoHoja } from './hoja'

export interface EntornoCarga {
  /** Datos para validar (null si no hay carpeta con datos). */
  contexto(): ContextoCarga | null
  comisionPct(): number
  /** CCL sugerido para una fecha, con su origen (para mostrarlo). */
  cclSugerido(fecha: string): { valor: number; origen: string } | null
  /** Guarda (alta, edición o baja) con el guardado seguro; devuelve el mensaje, o lanza un Error con el motivo. null = se canceló. */
  guardar(cambio: { mov?: MovApp; borrar?: string }): Promise<string | null>
  /** Avisos de borrar (ventas que quedarían sin tenencia) y el cambio del ratio del catálogo. */
  alBorrar(id: string): { errores: string[]; nota: string }
  /** Abre la ficha de un papel nuevo con ese ticker; al guardarlo, `alAgregar` con el ticker guardado. */
  agregarPapel(ticker: string, alAgregar: (ticker: string) => void): void
}

/** Operaciones del formulario de carga (el cambio de ratio se carga desde la ficha del papel, en el catálogo). */
export const OPERACIONES_CARGA: readonly OperacionApp[] = ['Compra', 'Dividendo', 'Venta']
/** Filtros de Ajustes › Movimientos (los cambios de ratio ya cargados también se ven ahí). */
export const OPERACIONES_LISTA: readonly OperacionApp[] = ['Compra', 'Dividendo', 'Venta', 'Ratio']

const N0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const N2 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pesos = (x: number) => `$ ${N0.format(Math.round(x))}`
const usd = (x: number) => `u$s ${N2.format(x)}`
const fechaAR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const nombreOp = (op: OperacionApp) => (op === 'Ratio' ? 'Split o cambio de ratio' : op)
const ratioTexto = (r: number | null | undefined) => (r ? `${N0.format(r)}:1` : '—')

// ---------- aviso flotante ----------

let temporizador: ReturnType<typeof setTimeout> | undefined
export function avisoFlotante(texto: string) {
  const t = $('aviso-flotante')
  $('aviso-flotante-texto').textContent = texto
  t.hidden = false
  clearTimeout(temporizador)
  temporizador = setTimeout(() => (t.hidden = true), 4500)
}

// ---------- formulario ----------

/**
 * Formulario de un movimiento: nuevo (sin `mov`) o para editar. `dentro`:
 * se abrió desde otra página (al guardar vuelve a ella); si no, cierra la ventana.
 * `ratioDe`: cambio de ratio nuevo de ese papel (desde su ficha del catálogo).
 * Un cambio de ratio (nuevo o para editar) tiene su propio formulario, sin
 * elegir la operación ni el papel.
 */
export function formularioMovimiento(env: EntornoCarga, mov: MovApp | undefined, dentro: boolean, opciones: { ratioDe?: string } = {}): Hijo[] {
  const ctx0 = env.contexto()
  const hoy = ctx0?.hoy ?? ''
  const editar = !!mov
  const modoRatio = mov ? mov.operacion === 'Ratio' : !!opciones.ratioDe
  const b: Borrador = mov
    ? {
        id: mov.id,
        operacion: mov.operacion,
        fecha: mov.fecha,
        ticker: mov.ticker,
        cantidad: numeroForm(mov.cantidad),
        precio: numeroForm(mov.precio),
        ccl: numeroForm(mov.ccl),
        comision: numeroForm(mov.comision),
        dividendo: numeroForm(mov.dividendo),
        ratioNuevo: numeroForm(mov.ratioNuevo),
      }
    : { operacion: modoRatio ? 'Ratio' : 'Compra', fecha: hoy, ticker: opciones.ratioDe ?? '', cantidad: '', precio: '', ccl: '', comision: '', dividendo: '', ratioNuevo: '' }
  // Comisión y CCL calculados mientras no se escriban a mano.
  let comisionAuto = !editar
  let cclAuto = !editar
  let guardando = false

  const cuerpo = h('div', 'form-mov')
  const mensajeFinal = h('p', { class: 'mensaje', id: 'carga-mensaje', role: 'status' })
  const seg = h('div', { class: 'seg', id: 'carga-op', role: 'group', 'aria-label': 'Operación' }, ...OPERACIONES_CARGA.map((o) => h('button', { type: 'button', 'data-op': o }, o)))
  const btnGuardar = h('button', { type: 'button', class: 'boton', id: 'carga-guardar' }, 'Guardar')
  const btnBorrar = editar ? h('button', { type: 'button', class: 'boton peligro', id: 'carga-borrar' }, 'Borrar') : null

  // Campos (se arman una vez; se muestran según la operación).
  const entrada = (id: string, attrs: Record<string, string> = {}) => h('input', { id, autocomplete: 'off', ...attrs })
  const iTicker = entrada('carga-ticker', { placeholder: 'Ticker o empresa', autocapitalize: 'characters', spellcheck: 'false' })
  iTicker.dataset.sug = '1'
  // En un cambio de ratio, el papel es el de la ficha (o el del movimiento).
  if (modoRatio) iTicker.readOnly = true
  const iFecha = entrada('carga-fecha', { type: 'date', max: hoy })
  const iCantidad = entrada('carga-cantidad', { inputmode: 'numeric' })
  const iPrecio = entrada('carga-precio', { inputmode: 'decimal' })
  const iCcl = entrada('carga-ccl', { inputmode: 'decimal' })
  const iComision = entrada('carga-comision', { inputmode: 'decimal' })
  const iDividendo = entrada('carga-dividendo', { inputmode: 'decimal' })
  const iRatio = entrada('carga-ratio', { inputmode: 'decimal' })
  const sugerencias = h('div', { class: 'sug', id: 'carga-sug', hidden: true })
  const info = h('div', { class: 'msg i', id: 'carga-info' })
  const autoComision = h('span', { class: 'auto', id: 'carga-com-auto' })
  const autoCcl = h('span', { class: 'auto', id: 'carga-ccl-auto' })
  const totales = h('div', { class: 'tot', id: 'carga-totales', hidden: true })

  const cajas = new Map<Campo, HTMLElement>()
  const mensajes = new Map<Campo, HTMLElement>()
  const campo = (c: Campo, etiqueta: Hijo, input: HTMLInputElement, antes?: string, despues?: string) => {
    const caja = h('div', 'inp', antes ? h('span', 'u', antes) : null, input, despues ? h('span', 'u', despues) : null)
    const msj = h('div', { 'data-m': c })
    cajas.set(c, caja)
    mensajes.set(c, msj)
    return h('div', { class: 'f', 'data-campo': c }, h('label', { for: input.id }, etiqueta), caja, msj)
  }
  const fPapel = campo('ticker', 'Papel', iTicker)
  fPapel.insertBefore(sugerencias, mensajes.get('ticker')!)
  fPapel.insertBefore(info, mensajes.get('ticker')!)
  const fFecha = campo('fecha', 'Fecha', iFecha)
  const etqCantidad = h('span', { id: 'carga-cantidad-etq' })
  const fCantidad = campo('cantidad', etqCantidad, iCantidad)
  // Split o cambio de ratio: CEDEARs recibidos con signo (los teclados numéricos no siempre tienen «−»).
  const btnSigno = h('button', { type: 'button', class: 'signo', id: 'carga-signo', 'aria-label': 'Cambiar el signo (reverse split)', hidden: true }, '±')
  cajas.get('cantidad')!.append(btnSigno)
  const ayudaRatio = h('div', { class: 'msg i', id: 'carga-ayuda-ratio', hidden: true }, 'Positivo: te dieron CEDEARs. 0: no cambió la cantidad (BYMA cambió el ratio). Negativo (±): reverse split, te quedan menos.')
  fCantidad.insertBefore(ayudaRatio, mensajes.get('cantidad')!)
  const fPrecio = campo('precio', 'Precio por CEDEAR', iPrecio, '$')
  const fCcl = campo('ccl', h('span', undefined, 'CCL ', autoCcl), iCcl, '$')
  const fComision = campo('comision', h('span', undefined, 'Comisión ', autoComision), iComision, '$')
  const fDividendo = campo('dividendo', 'Dividendo cobrado', iDividendo, 'u$s')
  const fRatio = campo('ratioNuevo', 'Ratio nuevo', iRatio, undefined, ':1')
  const general = h('div', { 'data-m': 'general' })
  mensajes.set('general', general)
  const filaCant = h('div', 'two', fCantidad, fPrecio, fRatio)
  const filaCcl = h('div', 'two', fCcl, fComision)
  cuerpo.append(...(modoRatio ? [] : [h('div', 'f', seg)]), fPapel, fFecha, fDividendo, filaCant, filaCcl, totales, general)

  const valores = () => {
    iTicker.value = b.ticker
    iFecha.value = b.fecha
    iCantidad.value = b.cantidad
    iPrecio.value = b.precio
    iCcl.value = b.ccl
    iComision.value = b.comision
    iDividendo.value = b.dividendo
    iRatio.value = b.ratioNuevo
  }

  function recalcularAutos() {
    const ctx = env.contexto()
    if (cclAuto && b.fecha && (b.operacion === 'Compra' || b.operacion === 'Venta')) {
      const s = env.cclSugerido(b.fecha)
      b.ccl = s ? numeroForm(Math.round(s.valor * 100) / 100) : ''
      autoCcl.textContent = s ? s.origen : ''
      if (document.activeElement !== iCcl) iCcl.value = b.ccl
    }
    autoCcl.hidden = !cclAuto || !b.ccl
    if (comisionAuto && (b.operacion === 'Compra' || b.operacion === 'Venta')) {
      const p = leerNumeroForm(b.precio)
      const q = leerNumeroForm(b.cantidad)
      b.comision = p && q && p > 0 && q > 0 ? numeroForm(comisionDe(p, q, env.comisionPct())) : ''
      if (document.activeElement !== iComision) iComision.value = b.comision
    }
    autoComision.textContent = `${N2.format(env.comisionPct()).replace(/,?0+$/, '')}%`
    autoComision.hidden = !comisionAuto
    // Ratio: se propone el del catálogo (el actual) para editarlo.
    if (b.operacion === 'Ratio' && !b.ratioNuevo && ctx?.catalogo.get(b.ticker)?.ratio) {
      b.ratioNuevo = numeroForm(ctx.catalogo.get(b.ticker)!.ratio)
      iRatio.value = b.ratioNuevo
    }
  }

  function refrescar(completo: boolean): ReturnType<typeof validar> | null {
    const ctx = env.contexto()
    if (!ctx) return null
    seg.querySelectorAll<HTMLButtonElement>('button').forEach((x) => x.classList.toggle('on', x.dataset.op === b.operacion))
    const esDiv = b.operacion === 'Dividendo'
    const esRatio = b.operacion === 'Ratio'
    fDividendo.hidden = !esDiv
    filaCant.hidden = esDiv
    fPrecio.hidden = esRatio
    fRatio.hidden = !esRatio
    filaCcl.hidden = esDiv || esRatio
    etqCantidad.textContent = esRatio ? 'CEDEARs recibidos' : 'Cantidad (CEDEARs)'
    btnSigno.hidden = !esRatio
    ayudaRatio.hidden = !esRatio
    recalcularAutos()
    const papel = ctx.catalogo.get(b.ticker)
    const tenencia = papel && b.fecha ? tenenciaEn(ctx.movimientos, ctx.validos, b.ticker, b.fecha, b.id) : null
    info.textContent = papel ? `${papel.empresa} · ratio ${ratioTexto(papel.ratio)} · ${b.fecha === ctx.hoy ? 'tenés' : `al ${fechaAR(b.fecha)} tenías`} ${N0.format(tenencia ?? 0)} CEDEARs` : ''
    const r = validar(b, ctx, completo)
    if (mensajeFinal.dataset.revisar && !r.mensajes.some((m) => m.tipo === 'error')) {
      mensajeFinal.textContent = ''
      delete mensajeFinal.dataset.revisar
    }
    for (const [c, el] of mensajes) vaciar(el, ...r.mensajes.filter((m) => m.campo === c).map((m: Mensaje) => h('div', `msg ${m.tipo === 'error' ? 'e' : 'w'}`, m.texto)))
    for (const [c, caja] of cajas) caja.classList.toggle('bad', r.mensajes.some((m) => m.campo === c && m.tipo === 'error'))
    // Totales.
    vaciar(totales)
    const fila = (k: string, v: string) => h('div', undefined, h('span', undefined, k), h('b', undefined, v))
    if (esRatio && papel) {
      const recibidos = leerNumeroForm(b.cantidad) || 0
      const nuevo = leerNumeroForm(b.ratioNuevo)
      const viejo = ratioAntesDe(ctx, b) ?? papel.ratio
      const q = tenencia ?? 0
      totales.append(fila('CEDEARs', `${N0.format(q)} → ${N0.format(q + recibidos)}`), fila('Ratio', `${ratioTexto(viejo)} → ${ratioTexto(nuevo || viejo)}`))
      // El split en EE.UU. que explica el cambio (el valor de la tenencia no cambia).
      if (q > 0 && q + recibidos > 0 && nuevo && viejo) {
        const sp = splitImplicito(q, q + recibidos, viejo, nuevo)
        totales.append(fila('En EE.UU.', Math.abs(sp - 1) < 0.005 ? 'sin split' : textoSplit(sp).replace(/^Split/, 'split').replace(/^Reverse/, 'reverse')))
      }
    } else if (!esDiv) {
      const monto = (leerNumeroForm(b.precio) || 0) * (leerNumeroForm(b.cantidad) || 0)
      const com = leerNumeroForm(b.comision) || 0
      const ccl = leerNumeroForm(b.ccl) || 0
      if (monto > 0 && ccl > 0) {
        const total = b.operacion === 'Compra' ? monto + com : monto - com
        totales.append(fila('Monto', pesos(monto)), fila(b.operacion === 'Compra' ? 'Total con comisión' : 'Neto de comisión', pesos(total)), fila('En dólares', usd(total / ccl)))
      }
    }
    totales.hidden = !totales.childElementCount
    return r
  }

  function sugerir() {
    const ctx = env.contexto()
    const q = normalizarTexto(iTicker.value)
    vaciar(sugerencias)
    if (modoRatio || !ctx || !q || (ctx.catalogo.get(iTicker.value.trim().toUpperCase())?.ticker === iTicker.value.trim().toUpperCase() && document.activeElement !== iTicker)) {
      sugerencias.hidden = true
      return
    }
    const lista = [...ctx.catalogo.values()]
      .filter((p) => normalizarTexto(p.ticker).startsWith(q) || normalizarTexto(p.empresa).includes(q))
      .sort((a, c) => Number(!normalizarTexto(a.ticker).startsWith(q)) - Number(!normalizarTexto(c.ticker).startsWith(q)) || a.ticker.localeCompare(c.ticker))
      .slice(0, 8)
    if (lista.length) sugerencias.append(...lista.map((p) => h('button', { type: 'button', 'data-ticker': p.ticker }, h('b', undefined, p.ticker), h('span', undefined, p.empresa))))
    else {
      const t = iTicker.value.trim().toUpperCase()
      sugerencias.append(
        h(
          'div',
          'msg e',
          'No está en el catálogo. ',
          /^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(t) ? h('button', { type: 'button', class: 'enlace', 'data-agregar': t, id: 'carga-agregar-papel' }, `Agregar ${t} al catálogo`) : null,
        ),
      )
    }
    sugerencias.hidden = false
  }

  // Eventos.
  seg.addEventListener('click', (e) => {
    const op = (e.target as Element).closest<HTMLElement>('[data-op]')?.dataset.op as OperacionApp | undefined
    if (!op || op === b.operacion) return
    b.operacion = op
    if (op === 'Ratio') b.ratioNuevo = ''
    refrescar(false)
  })
  const enlazar = (input: HTMLInputElement, k: keyof Borrador, alEscribir?: () => void) => {
    input.addEventListener('input', () => {
      ;(b[k] as string) = input.value
      alEscribir?.()
      refrescar(false)
    })
  }
  enlazar(iFecha, 'fecha')
  enlazar(iCantidad, 'cantidad')
  btnSigno.addEventListener('click', () => {
    const v = iCantidad.value.trim()
    iCantidad.value = v.startsWith('-') || v.startsWith('−') ? v.slice(1) : `-${v}`
    b.cantidad = iCantidad.value
    refrescar(false)
    iCantidad.focus()
  })
  enlazar(iPrecio, 'precio')
  enlazar(iCcl, 'ccl', () => (cclAuto = false))
  enlazar(iComision, 'comision', () => (comisionAuto = false))
  enlazar(iDividendo, 'dividendo')
  enlazar(iRatio, 'ratioNuevo')
  iTicker.addEventListener('input', () => {
    b.ticker = iTicker.value.trim().toUpperCase()
    if (b.operacion === 'Ratio') b.ratioNuevo = ''
    sugerir()
    refrescar(false)
  })
  iTicker.addEventListener('focus', sugerir)
  sugerencias.addEventListener('click', (e) => {
    const nuevo = (e.target as Element).closest<HTMLElement>('[data-agregar]')?.dataset.agregar
    if (nuevo) {
      sugerencias.hidden = true
      env.agregarPapel(nuevo, (t) => {
        b.ticker = t
        iTicker.value = t
        refrescar(false)
      })
      return
    }
    const t = (e.target as Element).closest<HTMLElement>('[data-ticker]')?.dataset.ticker
    if (!t) return
    b.ticker = t
    iTicker.value = t
    if (b.operacion === 'Ratio') b.ratioNuevo = ''
    sugerencias.hidden = true
    refrescar(false)
    ;(b.operacion === 'Dividendo' ? iDividendo : iCantidad).focus()
  })
  // Tocar una sugerencia no tiene que cerrar el teclado antes del clic.
  sugerencias.addEventListener('mousedown', (e) => e.preventDefault())

  const terminar = (texto: string) => {
    avisoFlotante(texto)
    if (dentro) atras()
    else cerrar()
  }
  const ocupado = (si: boolean) => {
    guardando = si
    btnGuardar.disabled = si
    if (btnBorrar) btnBorrar.disabled = si
  }
  const fallo = (e: unknown) => {
    mensajeFinal.textContent = e instanceof Error ? e.message : String(e)
    mensajeFinal.className = 'mensaje error'
  }

  btnGuardar.addEventListener('click', async () => {
    if (guardando) return
    const r = refrescar(true)
    if (!r) return fallo(new Error('No hay carpeta de datos con los archivos de la app.'))
    if (!r.mov) {
      mensajeFinal.textContent = 'Revisá los campos marcados.'
      mensajeFinal.className = 'mensaje error'
      mensajeFinal.dataset.revisar = '1'
      cuerpo.querySelector<HTMLInputElement>('.inp.bad input')?.focus()
      return
    }
    const ctx = env.contexto()!
    const m: MovApp = { ...r.mov, id: b.id ?? nuevoId(ctx.movimientos) }
    ocupado(true)
    mensajeFinal.textContent = 'Guardando…'
    mensajeFinal.className = 'mensaje'
    try {
      const texto = await env.guardar({ mov: m })
      if (texto === null) {
        mensajeFinal.textContent = 'No se guardó.'
        return
      }
      terminar(texto)
    } catch (e) {
      fallo(e)
      refrescar(false)
    } finally {
      ocupado(false)
    }
  })
  btnBorrar?.addEventListener('click', async () => {
    if (guardando || !mov) return
    const { errores, nota } = env.alBorrar(mov.id)
    if (errores.length) return fallo(new Error(`No se puede borrar: ${errores.join(' ')}`))
    if (!confirm(`¿Borrar este movimiento?\n\n${resumenMov(mov)}\n\nAntes se guarda una copia de movimientos.csv en respaldo/.${nota ? `\n\n${nota}` : ''}`)) return
    ocupado(true)
    try {
      const texto = await env.guardar({ borrar: mov.id })
      if (texto === null) mensajeFinal.textContent = 'No se borró.'
      else terminar(texto)
    } catch (e) {
      fallo(e)
    } finally {
      ocupado(false)
    }
  })

  valores()
  refrescar(false)
  return [
    encabezadoHoja(
      modoRatio ? (editar ? 'Editar split o cambio de ratio' : 'Split o cambio de ratio') : editar ? 'Editar movimiento' : 'Cargar movimiento',
      editar ? `${mov!.id} · ${nombreOp(mov!.operacion)} ${mov!.ticker}` : modoRatio ? b.ticker : undefined,
    ),
    cuerpo,
    mensajeFinal,
    h('div', 'botones pie-form', btnBorrar, btnGuardar),
  ]
}

/** Una línea con el movimiento (para confirmar y avisar). */
export function resumenMov(m: MovApp): string {
  const partes = [`${nombreOp(m.operacion)} ${m.ticker}`, fechaAR(m.fecha)]
  if (m.operacion === 'Dividendo') partes.push(m.dividendo ? usd(m.dividendo) : '—')
  else partes.push(`${N0.format(m.cantidad ?? 0)} CEDEARs`)
  if ((m.operacion === 'Compra' || m.operacion === 'Venta') && m.precio) partes.push(`a ${pesos(m.precio)}`)
  if (m.operacion === 'Ratio') partes.push(`ratio ${ratioTexto(m.ratioNuevo)}`)
  return partes.join(' · ')
}

// ---------- lista (Ajustes › Movimientos) ----------

const filtros = { op: 'Todas' as 'Todas' | OperacionApp, q: '', cuantos: 100 }
let clave = ''

/** Pinta la lista (solo si cambiaron los datos o los filtros). */
export function pintarListaMovimientos(ctx: ContextoCarga | null, version: string, errores: Map<number, string[]>) {
  const k = `${version}|${filtros.op}|${filtros.q}|${filtros.cuantos}`
  if (k === clave) return
  clave = k
  const lista = $('movs-lista')
  vaciar(lista)
  if (!ctx) return
  document.querySelectorAll<HTMLButtonElement>('#movs-filtro button').forEach((b) => b.classList.toggle('on', b.dataset.op === filtros.op))
  const q = normalizarTexto(filtros.q)
  const todos = ctx.movimientos
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => (filtros.op === 'Todas' || m.operacion === filtros.op) && (!q || normalizarTexto(m.ticker).startsWith(q) || normalizarTexto(ctx.catalogo.get(m.ticker)?.empresa ?? '').includes(q)))
    // Los más nuevos arriba; en el mismo día, el último cargado primero.
    .sort((a, c) => (a.m.fecha < c.m.fecha ? 1 : a.m.fecha > c.m.fecha ? -1 : c.i - a.i))
  const vistos = todos.slice(0, filtros.cuantos)
  $('movs-cuenta').textContent = todos.length === ctx.movimientos.length ? `${N0.format(todos.length)} movimientos` : `${N0.format(todos.length)} de ${N0.format(ctx.movimientos.length)} movimientos`
  if (!todos.length) {
    lista.append(h('p', 'cap vacio', 'Sin resultados.'))
    return
  }
  lista.append(
    h(
      'div',
      'grp',
      ...vistos.map(({ m, i }) => {
        const err = errores.get(i)
        let derecha: Hijo
        if (m.operacion === 'Dividendo') derecha = h('span', 'up', m.dividendo ? `+${usd(m.dividendo)}` : '—')
        else if (m.operacion === 'Ratio') derecha = h('span', undefined, `+${N0.format(m.cantidad ?? 0)} CEDEARs`, h('small', undefined, `ratio ${ratioTexto(m.ratioNuevo)}`))
        else
          derecha = h(
            'span',
            undefined,
            `${m.operacion === 'Venta' ? '−' : '+'}${N0.format(m.cantidad ?? 0)} CEDEARs`,
            h('small', undefined, m.precio && m.cantidad ? `${pesos(m.precio * m.cantidad)}${m.ccl ? ` · CCL ${N0.format(m.ccl)}` : ''}` : '—'),
          )
        return h(
          'button',
          { type: 'button', class: `row mov-fila${err ? ' con-error' : ''}`, 'data-mov': m.id },
          h('span', 't', h('b', undefined, m.ticker || '—', ' ', h('span', 'op', nombreOp(m.operacion))), h('small', undefined, m.fecha ? fechaAR(m.fecha) : 'sin fecha'), err ? h('small', 'error', err.join(' ')) : null),
          h('span', 'r', derecha),
        )
      }),
    ),
  )
  if (todos.length > vistos.length) lista.append(h('button', { type: 'button', class: 'boton secundario', id: 'movs-mas' }, `Mostrar más (${N0.format(todos.length - vistos.length)})`))
}

/** Búsqueda, filtro y «Mostrar más». `repintar` vuelve a pintar la lista. */
export function iniciarListaMovimientos(repintar: () => void) {
  const q = $<HTMLInputElement>('movs-buscar')
  q.addEventListener('input', () => {
    filtros.q = q.value
    filtros.cuantos = 100
    repintar()
  })
  $('movs-filtro').addEventListener('click', (e) => {
    const op = (e.target as Element).closest<HTMLElement>('[data-op]')?.dataset.op
    if (!op) return
    filtros.op = op as typeof filtros.op
    filtros.cuantos = 100
    repintar()
  })
  $('movs-lista').addEventListener('click', (e) => {
    if ((e.target as Element).closest('#movs-mas')) {
      filtros.cuantos += 100
      repintar()
    }
  })
}

/** Para volver a pintar aunque no cambie nada (por ejemplo, al abrir la página). */
export const invalidarLista = () => (clave = '')
