import './estilos.css'
import * as archivo from './archivo'
import type { LecturaGuardada } from './archivo'
import { registrarServiceWorker, versionServiceWorker } from './actualizacion'
import * as f from './formato'
import { COLS_MOV, HOJA_CAT, HOJA_MOV, type Movimiento } from './planilla'
import * as precios from './precios'
import type { PreciosGuardados, ResultadoActualizacion } from './precios'

// ---------- utilidades de DOM (sin innerHTML: el contenido viene del archivo) ----------

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

type Hijo = Node | string | null | undefined | false
function el<K extends keyof HTMLElementTagNameMap>(tag: K, clase?: string, ...hijos: Hijo[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  if (clase) e.className = clase
  for (const h of hijos) if (h !== null && h !== undefined && h !== false) e.append(h)
  return e
}
function fila(celdas: (HTMLTableCellElement | string)[], clase?: string): HTMLTableRowElement {
  const tr = el('tr', clase)
  for (const c of celdas) tr.append(typeof c === 'string' ? el('td', undefined, c) : c)
  return tr
}
const tdNum = (texto: string) => el('td', 'num', texto)
function encabezado(tabla: HTMLTableElement, cols: string[]) {
  const thead = el('thead')
  const tr = el('tr')
  for (const c of cols) tr.append(el('th', undefined, c))
  thead.append(tr)
  tabla.append(thead)
}
function textoError(e: unknown): string {
  if (e instanceof DOMException || e instanceof Error) return `${e.name}: ${e.message}`
  return String(e)
}

// ---------- estado ----------

let lectura: LecturaGuardada | undefined
let lecturaEsDeAhora = false
let handle: FileSystemFileHandle | undefined
let leyendo = false
let ultimoIntentoLectura = 0

let datosPrecios: PreciosGuardados | undefined
let resultadoPrecios: ResultadoActualizacion | undefined
let actualizandoPrecios = false
let tickersConsultados = ''

const MIN_ENTRE_PRECIOS_MS = 5 * 60 * 1000

// ---------- archivo ----------

function mensajeArchivo(texto: string, clase = '') {
  const p = $('archivo-mensaje')
  p.textContent = texto
  p.className = clase
}

function pintarEstadoArchivo() {
  const info = $('archivo-info')
  info.replaceChildren()
  if (lectura) {
    info.append(
      el('strong', undefined, lectura.nombreArchivo),
      ` — última lectura: ${f.fechaHora(lectura.leidoEn)}`,
      el('span', 'tenue', ` (archivo modificado: ${f.fechaHora(lectura.modificadoEn)})`),
    )
    if (!lecturaEsDeAhora) info.append(el('div', 'aviso-viejo', 'Mostrando la copia guardada de la última lectura.'))
  } else {
    info.textContent = 'Todavía no se leyó ningún archivo.'
  }
  $('btn-releer').hidden = !handle || !archivo.soportaAPI()
  $('btn-elegir').textContent = handle || (!archivo.soportaAPI() && lectura) ? 'Elegir otro archivo' : 'Elegir archivo'
}

async function intentarLeer(origen: 'inicio' | 'volver' | 'boton' | 'elegido') {
  if (leyendo) return
  if (origen === 'volver' && Date.now() - ultimoIntentoLectura < 2000) return
  ultimoIntentoLectura = Date.now()
  const btnPermitir = $('btn-permitir')
  btnPermitir.hidden = true
  if (!archivo.soportaAPI()) {
    if (origen === 'inicio' && !lectura) mensajeArchivo('Elegí la planilla .xlsx con el botón "Elegir archivo".')
    return
  }
  handle ??= await archivo.handleGuardado()
  pintarEstadoArchivo()
  if (!handle) {
    mensajeArchivo('Elegí la planilla .xlsx con el botón "Elegir archivo".')
    return
  }
  let permiso: archivo.EstadoPermiso
  try {
    permiso = await archivo.estadoPermiso(handle)
  } catch (e) {
    mensajeArchivo(`No se pudo consultar el permiso: ${textoError(e)}`, 'error')
    return
  }
  if (permiso === 'hay-que-pedir') {
    mensajeArchivo(`El navegador pide confirmar el acceso a "${handle.name}".`, 'aviso-viejo')
    btnPermitir.hidden = false
    return
  }
  if (permiso === 'denegado') {
    mensajeArchivo(`El acceso a "${handle.name}" está denegado. Elegí el archivo de nuevo.`, 'error')
    return
  }
  const h = handle
  await leer(h.name, () => archivo.leerArchivo(h))
}

/** Lectura común a los dos caminos (handle guardado o <input type="file">). */
async function leer(nombre: string, lecturaNueva: () => Promise<LecturaGuardada>) {
  if (leyendo) return
  leyendo = true
  mensajeArchivo('Leyendo…')
  try {
    const nueva = await lecturaNueva()
    lectura = nueva
    lecturaEsDeAhora = true
    const resumen = `${nueva.datos.movimientos.length} movimientos, ${nueva.datos.catalogo.length} papeles en el catálogo`
    if (nueva.diagnosticoRespaldo) {
      mensajeArchivo(
        `Leído correctamente con el lector de respaldo (${resumen}). read-excel-file no pudo descomprimirlo: ` +
          'copiá el diagnóstico y pasalo para corregir la causa.',
        'aviso-viejo',
      )
      mostrarDiagnostico(nueva.diagnosticoRespaldo)
    } else {
      ocultarDiagnostico()
      mensajeArchivo(`Leído correctamente (${resumen}).`, 'ok')
    }
    pintarTodo()
    actualizarPreciosSiHaceFalta()
  } catch (e) {
    const detalle = e instanceof archivo.ErrorLectura ? e.message : textoError(e)
    mensajeArchivo(`No se pudo leer "${nombre}": ${detalle}. Se muestran los últimos datos leídos.`, 'error')
    if (e instanceof archivo.ErrorLectura) mostrarDiagnostico(e.diagnostico)
  } finally {
    leyendo = false
    pintarEstadoArchivo()
  }
}

// ---------- diagnóstico ----------

function mostrarDiagnostico(texto: string) {
  $('diagnostico-texto').textContent = texto
  $('diagnostico-copiado').textContent = ''
  $('diagnostico').hidden = false
}

function ocultarDiagnostico() {
  $('diagnostico').hidden = true
  $('diagnostico-texto').textContent = ''
}

async function copiarDiagnostico() {
  const pre = $('diagnostico-texto')
  const aviso = $('diagnostico-copiado')
  try {
    if (!navigator.clipboard?.writeText) throw new Error('portapapeles no disponible')
    await navigator.clipboard.writeText(pre.textContent ?? '')
    aviso.textContent = 'Copiado.'
  } catch {
    // Sin portapapeles: dejar el texto seleccionado para copiarlo a mano.
    const sel = window.getSelection()
    const rango = document.createRange()
    rango.selectNodeContents(pre)
    sel?.removeAllRanges()
    sel?.addRange(rango)
    aviso.textContent = 'No se pudo copiar solo: el texto quedó seleccionado, copialo a mano.'
  }
}

// ---------- precios ----------

function tickersCatalogo(): string[] {
  return (lectura?.datos.catalogo ?? []).map((c) => c.ticker).filter((t): t is string => !!t)
}

function actualizarPreciosSiHaceFalta() {
  const tickers = tickersCatalogo()
  const clave = tickers.slice().sort().join(',')
  const viejo = !resultadoPrecios || Date.now() - resultadoPrecios.guardado.actualizadoEn > MIN_ENTRE_PRECIOS_MS
  if (clave !== tickersConsultados || viejo) actualizarPrecios()
}

async function actualizarPrecios() {
  if (actualizandoPrecios) return
  actualizandoPrecios = true
  const boton = $<HTMLButtonElement>('btn-precios')
  boton.disabled = true
  $('precios-info').textContent = 'Actualizando precios…'
  const tickers = tickersCatalogo()
  try {
    resultadoPrecios = await precios.actualizarPrecios(tickers)
    datosPrecios = resultadoPrecios.guardado
    tickersConsultados = tickers.slice().sort().join(',')
  } catch (e) {
    resultadoPrecios = undefined
    $('precios-errores').replaceChildren(el('ul', 'errores', el('li', undefined, `Error inesperado: ${textoError(e)}`)))
  } finally {
    actualizandoPrecios = false
    boton.disabled = false
    pintarTodo()
  }
}

function pintarEstadoPrecios() {
  const ccl = datosPrecios?.ccl
  const pCcl = $('precios-ccl')
  pCcl.replaceChildren()
  if (ccl) {
    pCcl.append(
      el('strong', undefined, `CCL usado: $ ${f.numero(ccl.valor)}`),
      ` — fuente: ${ccl.fuente} (${ccl.detalle}) — obtenido ${f.fechaHora(ccl.obtenidoEn)}`,
    )
    if (!resultadoPrecios?.cclNuevo) pCcl.append(el('div', 'aviso-viejo', 'CCL NO actualizado: es el último guardado.'))
  } else {
    pCcl.append(el('span', 'error', 'Sin CCL (no hay dato actual ni guardado).'))
  }

  const info = $('precios-info')
  if (actualizandoPrecios) info.textContent = 'Actualizando precios…'
  else if (!datosPrecios || !datosPrecios.actualizadoEn) info.textContent = 'Todavía no hay precios.'
  else {
    info.replaceChildren(`Precios: última actualización ${f.fechaHora(datosPrecios.actualizadoEn)}.`)
    if (!resultadoPrecios) {
      info.append(el('div', 'aviso-viejo', 'Datos guardados de una sesión anterior: NO están actualizados.'))
    }
    if (!navigator.onLine) info.append(el('div', 'aviso-viejo', 'Sin conexión: se muestran los últimos precios guardados, no están actualizados.'))
  }

  const cont = $('precios-errores')
  cont.replaceChildren()
  if (resultadoPrecios?.errores.length) {
    cont.append(el('p', 'error', 'Errores en los pedidos:'))
    const ul = el('ul', 'errores')
    for (const e of resultadoPrecios.errores) ul.append(el('li', undefined, e))
    cont.append(ul)
  }
}

// ---------- tablas ----------

function pintarErrores() {
  const errores = lectura?.datos.errores ?? []
  $('errores').hidden = errores.length === 0
  const t = $<HTMLTableElement>('tabla-errores')
  t.replaceChildren()
  encabezado(t, ['Hoja', 'Fila', 'Columna', 'Error'])
  const tb = el('tbody')
  for (const e of errores) tb.append(fila([e.hoja, e.fila ? String(e.fila) : '—', e.columna || '—', e.mensaje]))
  t.append(tb)
}

function pintarCatalogo() {
  const t = $<HTMLTableElement>('tabla-catalogo')
  t.replaceChildren()
  encabezado(t, ['Ticker', 'Empresa', 'Ratio', 'Precio USD', 'Fuente', 'Precio teórico ARS'])
  const tb = el('tbody')
  const ccl = datosPrecios?.ccl?.valor ?? null
  const actualizadoAhora = resultadoPrecios?.guardado.actualizadoEn
  for (const c of lectura?.datos.catalogo ?? []) {
    const p = c.ticker ? datosPrecios?.porTicker[c.ticker] : undefined
    const sinNuevo = c.ticker ? resultadoPrecios?.sinPrecioNuevo[c.ticker] : undefined
    let tdPrecio: HTMLTableCellElement
    let tdFuente: HTMLTableCellElement
    let teorico = ''
    if (!p) {
      tdPrecio = el('td', 'sin-precio', 'sin precio')
      tdFuente = el('td', 'tenue', sinNuevo ?? (resultadoPrecios ? '' : 'todavía no se consultó'))
    } else {
      tdPrecio = tdNum(f.numero(p.precio))
      const viejo = !actualizadoAhora || p.obtenidoEn !== actualizadoAhora
      tdFuente = el(
        'td',
        undefined,
        p.fuente,
        p.motivoRespaldo ? el('span', 'tenue', ` (respaldo; ${p.motivoRespaldo})`) : null,
        viejo ? el('div', 'aviso-viejo', `guardado ${f.fechaHora(p.obtenidoEn)}, no actualizado`) : null,
      )
      if (ccl && c.ratio) teorico = f.numero((p.precio / c.ratio) * ccl)
    }
    tb.append(
      fila(
        [
          c.ticker ?? '(vacío)',
          c.empresa,
          tdNum(c.ratio !== null ? f.cantidad(c.ratio) : ''),
          tdPrecio,
          tdFuente,
          p ? tdNum(teorico || (ccl ? '' : 'sin CCL')) : el('td', 'sin-precio', 'sin precio'),
        ],
        c.conError ? 'con-error' : undefined,
      ),
    )
  }
  t.append(tb)
}

function valorMovimiento(m: Movimiento, i: number): HTMLTableCellElement {
  const crudo = m.crudo[i]
  const col = COLS_MOV[i]
  const n = (v: number | null, dec = 2) => tdNum(v !== null ? f.numero(v, dec) : crudo)
  switch (col) {
    case 'Fecha':
      return el('td', undefined, m.fecha ? f.fechaISOaAR(m.fecha) : crudo)
    case 'Cantidad':
      return tdNum(m.cantidad !== null ? f.cantidad(m.cantidad) : crudo)
    case 'Monto ARS':
      return n(m.montoARS)
    case 'Comisión ARS':
      return n(m.comisionARS)
    case 'CCL':
      return n(m.ccl)
    case 'Monto USD':
      return n(m.montoUSD)
    default:
      return el('td', undefined, crudo)
  }
}

function pintarMovimientos() {
  const t = $<HTMLTableElement>('tabla-movimientos')
  t.replaceChildren()
  encabezado(t, ['Fila', ...COLS_MOV])
  const tb = el('tbody')
  for (const m of lectura?.datos.movimientos ?? []) {
    tb.append(fila([tdNum(String(m.fila)), ...COLS_MOV.map((_, i) => valorMovimiento(m, i))], m.conError ? 'con-error' : undefined))
  }
  t.append(tb)
}

function pintarTodo() {
  pintarEstadoArchivo()
  pintarEstadoPrecios()
  pintarErrores()
  pintarCatalogo()
  pintarMovimientos()
}

// ---------- inicio ----------

async function iniciar() {
  registrarServiceWorker($('aviso-version'), $<HTMLButtonElement>('btn-actualizar-version'))

  const pie = $('pie')
  pie.textContent = `Compilada ${f.fechaHora(Date.parse(__FECHA_COMPILACION__))}. Hojas esperadas: "${HOJA_MOV}" y "${HOJA_CAT}". La app solo lee el archivo, nunca lo modifica.`
  versionServiceWorker().then((v) => {
    if (v) pie.textContent += ` Versión ${v}.`
  })

  // Sin showOpenFilePicker (Firefox, etc.): <input type="file"> común.
  // No se puede recordar el archivo: cada lectura se hace eligiéndolo.
  const conAPI = archivo.soportaAPI()
  $('archivo-aviso-navegador').hidden = conAPI
  const input = $<HTMLInputElement>('input-archivo')
  input.addEventListener('change', async () => {
    const file = input.files?.[0]
    input.value = '' // permite volver a elegir el mismo archivo después de editarlo
    if (file) await leer(file.name, () => archivo.procesarArchivo(file))
  })
  $('btn-copiar-diagnostico').addEventListener('click', () => copiarDiagnostico())

  // Mostrar enseguida lo último guardado.
  try {
    lectura = await archivo.ultimaLectura()
    datosPrecios = await precios.preciosGuardados()
  } catch (e) {
    mensajeArchivo(`No se pudieron leer los datos guardados (IndexedDB): ${textoError(e)}`, 'error')
  }
  pintarTodo()

  $('btn-elegir').addEventListener('click', async () => {
    if (!conAPI) {
      input.click()
      return
    }
    try {
      const h = await archivo.elegirArchivo()
      if (!h) return
      handle = h
      await intentarLeer('elegido')
    } catch (e) {
      mensajeArchivo(`No se pudo elegir el archivo: ${textoError(e)}`, 'error')
    }
  })
  $('btn-permitir').addEventListener('click', async () => {
    if (!handle) return
    try {
      const p = await archivo.pedirPermiso(handle)
      if (p === 'concedido') await intentarLeer('boton')
      else mensajeArchivo('No se concedió el acceso. Podés tocar "Permitir acceso" de nuevo o elegir el archivo otra vez.', 'error')
    } catch (e) {
      mensajeArchivo(`No se pudo pedir el permiso: ${textoError(e)}`, 'error')
    }
  })
  $('btn-releer').addEventListener('click', () => intentarLeer('boton'))
  $('btn-precios').addEventListener('click', () => actualizarPrecios())

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    intentarLeer('volver')
    if (lectura && !leyendo) actualizarPreciosSiHaceFalta()
  })
  window.addEventListener('online', () => pintarEstadoPrecios())
  window.addEventListener('offline', () => pintarEstadoPrecios())

  await intentarLeer('inicio')
  if (lectura && !resultadoPrecios && !actualizandoPrecios) actualizarPrecios()
}

iniciar()
