import './estilos.css'
import * as archivo from './archivo'
import * as carpetaApp from './datos/carpeta'
import { decodificar, leerCSV, textoProblema } from './datos/csv'
import { sectores } from './datos/catalogo'
import { ARCHIVOS, COMISION_INICIAL, importarPlanilla, leerTablas, textoArchivo, type LecturaTablas, type NombreArchivo } from './datos/tablas'
import type { LecturaGuardada } from './archivo'
import { ajustesConComision, archivosTras, erroresAlBorrar, leerNumeroForm, numeroForm, ratioCatalogoTras, tenenciaEn, type CambioRatioCatalogo, type ContextoCarga, type PapelCarga } from './datos/movimientos'
import type { MovApp } from './datos/tablas'
import { formularioMovimiento, iniciarListaMovimientos, invalidarLista, pintarListaMovimientos, resumenMov, type EntornoCarga } from './ui/carga'
import { abrirFicha, formularioSector, iniciarListaCatalogo, iniciarRelleno, invalidarCatalogo, pegarVarios, pintarListaCatalogo, pintarRelleno, pintarSectores, refrescarAbiertos, type EntornoCatalogo } from './ui/catalogo'
import { iniciarTeclado } from './ui/sugerencias'
import { registrarServiceWorker, versionServiceWorker } from './actualizacion'
import { actualizarCCLHistorial, cclHistorialGuardado, type CCLHistorialGuardado } from './fuentes/cclHistorial'
import { avanzarHistorial, estadoTiingo, historiales, type HistorialTicker } from './fuentes/historial'
import { finMesAnterior, proximoLugar, sumarDias, type EstadoTiingo } from './fuentes/planificador'
import { cambiosDeRatio, esCambioDeRatio, ratioEn, revisarRatios } from './calculo/ratios'
import { conSplits } from './fuentes/historial'
import { armarModelo, controlMovimientos, movimientosValidos, type Modelo } from './modelo'
import * as precios from './precios'
import type { PreciosGuardados, ResultadoActualizacion } from './precios'
import { mezclar, rellenoEfectivo, SPY, tickersAPedir } from './relleno'
import { iniciarAnalisis, pintarAnalisis } from './ui/analisis'
import { detalle, listaVentas, ordenPapeles, pintarCartera } from './ui/cartera'
import { iniciarDeslizar } from './ui/deslizar'
import { iniciarDividendos, pintarDividendos } from './ui/dividendos'
import { $, h, textoError, vaciar } from './ui/dom'
import { cargarPrefs, guardarPrefs, prefs, type Pestana } from './ui/estado'
import { aplicarTema } from './ui/tema'
import { fecha as fechaAR, fechaHora, hora, hoyISO, numero, pesos, usarCCL } from './ui/formato'
import { cantidad } from './formato'
import { redibujar } from './ui/graficos'
import { abrir, hojaAbierta, iniciarHoja, ir, paginaAbierta } from './ui/hoja'

// ---------- estado ----------

let lectura: LecturaGuardada | undefined
let lecturaEsDeAhora = false
let errorLectura = ''
let handle: FileSystemFileHandle | undefined
let leyendo = false
let ultimoIntentoLectura = 0
let pidePermiso = false

// Carpeta de datos de la app (si la hay, es la fuente de los datos; si no,
// la planilla de Excel, como antes).
let carpeta: FileSystemDirectoryHandle | undefined
let copia: carpetaApp.CopiaCarpeta | undefined
let tablasLeidas: LecturaTablas | undefined
/** La carpeta no tiene ninguno de los archivos de la app (todavía no se importó). */
let carpetaVacia = false
let guardando = false
/** Excel para importar (el leído o uno elegido en Importar). */
let excelImportar: LecturaGuardada | undefined
let excelImportarEsGuardado = false

let datosPrecios: PreciosGuardados | undefined
let resultadoPrecios: ResultadoActualizacion | undefined
let actualizandoPrecios = false
let tickersConsultados = ''
const MIN_ENTRE_PRECIOS_MS = 5 * 60 * 1000

let historial = new Map<string, HistorialTicker>()
let tiingo: EstadoTiingo | undefined
let erroresHistorial: string[] = []
let avanzando = false
let cclHist: CCLHistorialGuardado | undefined

let modelo: Modelo | null = null

// ---------- modelo y pantallas ----------

function recalcular() {
  modelo = lectura
    ? armarModelo({ datos: lectura.datos, precios: datosPrecios, historial, serieCCL: cclHist?.serie ?? [], hoy: hoyISO() })
    : null
  usarCCL(modelo ? modelo.ccl : () => datosPrecios?.ccl?.valor ?? null)
  pintar()
}

function pintar() {
  $('ccl-hoy').textContent = datosPrecios?.ccl ? pesos(datosPrecios.ccl.valor) : 'Sin datos'
  document.querySelectorAll<HTMLButtonElement>('#moneda button').forEach((b) => b.classList.toggle('on', b.dataset.moneda === prefs.moneda))
  document.querySelectorAll<HTMLButtonElement>('#pestanas button').forEach((b) => b.classList.toggle('on', b.dataset.pestana === prefs.pestana))
  document.querySelectorAll<HTMLInputElement>('.con-div').forEach((c) => (c.checked = prefs.conDiv))
  pintarHojaArchivo()
  pintarFranjas()

  $('inicio').hidden = !!modelo
  if (!modelo) {
    $('inicio-texto').textContent = errorLectura || 'Sin datos'
  }
  for (const v of ['cartera', 'analisis', 'dividendos'] as Pestana[]) $(`v-${v}`).hidden = !modelo || prefs.pestana !== v
  if (modelo) {
    if (prefs.pestana === 'cartera') pintarCartera(modelo)
    else if (prefs.pestana === 'analisis') pintarAnalisis(modelo)
    else pintarDividendos(modelo)
    // Ventana abierta (detalle o ventas): se actualiza con los datos nuevos.
    if (hojaAbierta?.startsWith('detalle-')) detalle(modelo, hojaAbierta.slice(8))
    else if (hojaAbierta === 'ventas') listaVentas(modelo)
  }
  guardarPrefs()
}

function pintarFranjas() {
  $('franja-permiso').hidden = !pidePermiso
  if (pidePermiso && carpeta) $('franja-permiso-texto').textContent = `El navegador pide confirmar el acceso a la carpeta "${carpeta.name}".`
  else if (pidePermiso && handle) $('franja-permiso-texto').textContent = `El navegador pide confirmar el acceso a "${handle.name}".`
  const n = lectura?.datos.errores.length ?? 0
  const conProblema = archivosConProblema()
  const texto = carpeta
    ? errorLectura
      ? 'No se pudo leer la carpeta de datos.'
      : conProblema.length
        ? `Revisá ${conProblema.join(', ')}: ${textoProblema(tablasLeidas!.control[conProblema[0]]![0])}.`
        : n
          ? `Los archivos de la app tienen ${n} ${n === 1 ? 'error' : 'errores'}.`
          : ''
    : errorLectura
      ? 'No se pudo leer la planilla.'
      : n
        ? `La planilla tiene ${n} ${n === 1 ? 'error' : 'errores'}.`
        : ''
  $('franja-errores').hidden = !texto
  $('franja-errores-texto').textContent = texto
  // Punto en el engranaje y en la fila de Ajustes que lleva al aviso.
  const datos = !!texto || pidePermiso || !!modelo?.advertencias.length
  const precios = !!resultadoPrecios?.errores.length
  const hist = !!erroresHistorial.length
  const punto = $('punto-ajustes')
  punto.hidden = !datos && !precios && !hist && !avisosRatios
  punto.classList.toggle('alerta', !!texto)
  $('punto-planilla').hidden = !datos || !!carpeta
  $('punto-planilla').classList.toggle('alerta', !!texto)
  $('punto-carpeta').hidden = !datos || !carpeta
  $('punto-carpeta').classList.toggle('alerta', !!texto)
  $('punto-precios').hidden = !precios
  $('punto-historial').hidden = !hist
  $('punto-ratios').hidden = !avisosRatios
}

/** Hay avisos en Cambios de ratio (se calcula al pintar Ajustes). */
let avisosRatios = false

// ---------- ventana del archivo ----------

function mensajeArchivo(texto: string, clase = '') {
  const p = $('archivo-mensaje')
  p.textContent = texto
  p.className = `mensaje ${clase}`.trim()
}

/**
 * Papeles propios: los que aparecen en movimientos válidos y están en el
 * Catálogo sin error. Solo de estos (más SPY y el relleno) se piden precios
 * e historial: el resto del Catálogo no se consulta.
 */
function tickersPropios(): string[] {
  if (!lectura) return []
  const okCat = new Set(lectura.datos.catalogo.filter((c) => !c.conError && c.ticker).map((c) => c.ticker!))
  return [...new Set(movimientosValidos(lectura.datos).map((m) => m.ticker))].filter((t) => okCat.has(t)).sort()
}

/** Relleno efectivo (hoja «Relleno» o lista fija, sin los papeles propios). */
function relleno() {
  return rellenoEfectivo(tickersPropios(), lectura?.datos.relleno)
}

/** «1:25» para un split 25:1 (y «4:1» para uno inverso de 1 cada 4). */
const textoSplit = (f: number) => (f >= 1 ? `${cantidad(f)}:1` : `1:${cantidad(1 / f)}`)

/**
 * Cambios de ratio (compras a cero) y splits de Tiingo de cada papel de
 * Movimientos, sin montos: para revisar que cada cambio esté bien cargado.
 */
function pintarCambiosRatio() {
  const filas: HTMLElement[] = []
  const avisos: HTMLElement[] = []
  const movs = lectura ? movimientosValidos(lectura.datos) : []
  const ratios = new Map((lectura?.datos.catalogo ?? []).filter((c) => !c.conError && c.ticker && c.ratio).map((c) => [c.ticker!, c.ratio!]))
  for (const t of [...new Set(movs.map((m) => m.ticker))].sort()) {
    const ratio = ratios.get(t)
    if (!ratio) continue
    const h0 = historial.get(t)
    const r = revisarRatios(movs.filter((m) => m.ticker === t), ratio, conSplits(h0) ? h0!.splits : undefined)
    for (const c of r.cambios)
      filas.push(
        h(
          'tr',
          undefined,
          h('td', undefined, t),
          h('td', undefined, fechaAR(c.fecha)),
          h('td', undefined, `${cantidad(c.antes)} → ${cantidad(c.despues)}`),
          h('td', undefined, c.ratioViejo === null ? '—' : cantidad(Math.round(c.ratioViejo * 1e4) / 1e4)),
          h('td', undefined, cantidad(c.ratioNuevo)),
          h('td', undefined, c.split ? `${fechaAR(c.split.fecha)} (${textoSplit(c.split.factor)})` : r.splitsConocidos ? 'ninguno' : 'sin datos todavía'),
          h('td', undefined, c.nota),
        ),
      )
    if (!r.splitsConocidos && r.cambios.length)
      avisos.push(h('div', 'aviso', `${t}: faltan los splits de Tiingo; su valor antes del ${fechaAR(r.cambios[r.cambios.length - 1].fecha)} figura «Sin datos» hasta que se vuelva a descargar su historial.`))
    for (const s of r.splitsSinCambio)
      avisos.push(h('div', 'error', `${t}: split ${textoSplit(s.factor)} en EE.UU. el ${fechaAR(s.fecha)} sin compra a cero: ¿falta cargar los CEDEARs recibidos?`))
  }
  $('ratios-vacio').hidden = !!filas.length || !!avisos.length
  avisosRatios = !!avisos.length
  $('fila-ratios').textContent = filas.length ? `${filas.length} ${filas.length === 1 ? 'cambio' : 'cambios'}` : 'Ninguno'
  vaciar(
    $('tabla-ratios'),
    h('tr', undefined, ...['Ticker', 'Compra a cero', 'CEDEARs', 'Ratio viejo (calc.)', 'Ratio nuevo', 'Split (Tiingo)', 'Nota'].map((x) => h('th', undefined, x))),
    ...filas,
  )
  $('tabla-ratios').hidden = !filas.length
  vaciar($('ratios-avisos'), ...avisos)
}

/** Ajustes › Catálogo: los papeles de la hoja Catálogo, como se leyeron. */
function pintarCatalogo() {
  const app = puedeCargar()
  $('cat-app').hidden = !app
  $('cat-planilla').hidden = app
  $('ir-sectores').hidden = !app
  $('relleno-app').hidden = !app
  $('relleno-lista').hidden = app
  if (app) {
    const l = tablasLeidas!
    const version = `${copia?.leidoEn}|${l.tablas.catalogo.length}|${l.tablas.movimientos.length}`
    pintarListaCatalogo(entornoCatalogo, version, paginaAbierta() === 'catalogo')
    $('fila-sectores').textContent = `${cantidad(sectores(l).length)} sectores`
    if (paginaAbierta() === 'sectores') pintarSectores(entornoCatalogo)
    if (paginaAbierta() === 'relleno') pintarRelleno(entornoCatalogo)
    refrescarAbiertos()
  }
  const cat = (lectura?.datos.catalogo ?? []).filter((c) => c.ticker)
  const conError = cat.filter((c) => c.conError).length
  $('fila-catalogo').textContent = lectura ? `${cantidad(cat.length)} papeles${conError ? `, ${conError} con error` : ''}` : 'Sin datos'
  $('catalogo-info').textContent = lectura ? `${cantidad(cat.length)} papeles${conError ? ` (${conError} con error: ver Planilla)` : ''}.` : 'Sin datos.'
  // Solo se arma la tabla con la página abierta (puede tener cientos de filas).
  if (paginaAbierta() !== 'catalogo') return vaciar($('tabla-catalogo'))
  vaciar(
    $('tabla-catalogo'),
    h('tr', undefined, ...['Ticker', 'Empresa', 'Sector', 'País', 'Ratio'].map((x) => h('th', undefined, x))),
    ...[...cat]
      .sort((a, b) => a.ticker!.localeCompare(b.ticker!))
      .map((c) =>
        h(
          'tr',
          c.conError ? 'descartada' : undefined,
          h('td', undefined, c.ticker),
          h('td', undefined, c.empresa || '—'),
          h('td', undefined, c.sector || '—'),
          h('td', undefined, c.pais || '—'),
          h('td', undefined, c.ratio === null ? '—' : cantidad(c.ratio)),
        ),
      ),
  )
}

function pintarHojaArchivo() {
  pintarCarpeta()
  pintarCarga()
  // Planilla
  const info = $('archivo-info')
  vaciar(info)
  if (lectura) {
    info.append(
      h('div', undefined, h('b', undefined, lectura.nombreArchivo)),
      h('div', 'cap', `Leído ${fechaHora(lectura.leidoEn)} · modificado ${fechaHora(lectura.modificadoEn)}`),
    )
    if (!lecturaEsDeAhora) info.append(h('div', 'aviso', 'Mostrando la copia guardada de la última lectura.'))
  } else info.textContent = 'Todavía no se leyó ningún archivo.'
  $('fila-planilla').textContent = errorLectura
    ? 'No se pudo leer'
    : pidePermiso
      ? 'Hay que permitir el acceso'
      : lectura
        ? `${lectura.nombreArchivo} · ${fechaHora(lectura.leidoEn)}`
        : 'Sin archivo'
  $('btn-releer').hidden = !handle || !archivo.soportaAPI()
  $('btn-permitir-hoja').hidden = !pidePermiso
  $('btn-elegir').textContent = handle || (!archivo.soportaAPI() && lectura) ? 'Elegir otro archivo' : 'Elegir archivo'

  const errores = lectura?.datos.errores ?? []
  if (errores.length && !errorLectura) $('fila-planilla').textContent = `${errores.length} ${errores.length === 1 ? 'error' : 'errores'} · ${$('fila-planilla').textContent}`
  $('errores').hidden = !errores.length
  vaciar(
    $('tabla-errores'),
    h('tr', undefined, h('th', undefined, 'Hoja'), h('th', undefined, 'Fila'), h('th', undefined, 'Columna'), h('th', undefined, 'Error')),
    ...errores.map((e) => h('tr', undefined, h('td', undefined, e.hoja), h('td', undefined, e.fila ? String(e.fila) : '—'), h('td', undefined, e.columna || '—'), h('td', undefined, e.mensaje))),
  )
  // Control de movimientos y relleno usado.
  const control = lectura ? controlMovimientos(lectura.datos) : []
  $('control').hidden = !control.length
  const cuenta = (e: string) => control.filter((c) => c.estado === e).length
  $('control-resumen').textContent = control.length ? `${cuenta('usada')} usadas, ${cuenta('descartada')} descartadas.` : 'Sin movimientos leídos.'
  $('fila-movimientos').textContent = control.length ? `${cantidad(cuenta('usada'))} usados${cuenta('descartada') ? `, ${cuenta('descartada')} descartados` : ''}` : 'Sin datos'
  vaciar(
    $('tabla-control'),
    h('tr', undefined, h('th', undefined, 'Fila'), h('th', undefined, 'Ticker'), h('th', undefined, 'Cantidad'), h('th', undefined, 'Estado'), h('th', undefined, 'Motivo')),
    ...control.map((c) =>
      h(
        'tr',
        c.estado === 'usada' ? undefined : c.estado,
        h('td', undefined, c.hasta > c.fila ? `${c.fila}–${c.hasta}` : String(c.fila)),
        h('td', undefined, c.ticker || '—'),
        h('td', undefined, c.cantidad === null ? '—' : numero(c.cantidad, 6)),
        h('td', undefined, c.estado === 'usada' ? 'Usada' : c.estado === 'descartada' ? 'Descartada' : 'Ignorada'),
        h('td', undefined, c.motivo || '—'),
      ),
    ),
  )
  const r = relleno()
  $('relleno-info').textContent = lectura
    ? `Papeles de relleno usados: ${r.tickers.length} (${r.origen === 'hoja' ? 'de la hoja «Relleno»' : 'lista fija; la planilla no tiene hoja «Relleno»'}).`
    : ''
  $('relleno-lista').textContent = lectura && r.tickers.length ? [...r.tickers].sort().join(', ') : ''
  $('fila-relleno').textContent = lectura ? `${r.tickers.length} papeles` : 'Sin datos'
  pintarCatalogo()

  pintarCambiosRatio()

  const adv = modelo?.advertencias ?? []
  $('advertencias').hidden = !adv.length
  vaciar($('lista-advertencias'), ...adv.map((a) => h('p', undefined, a)))

  // Precios de hoy (solo se nombran los tickers del Catálogo).
  const ccl = datosPrecios?.ccl
  const pCcl = $('precios-ccl')
  vaciar(pCcl)
  if (ccl) {
    pCcl.append(h('div', undefined, h('b', undefined, `CCL ${pesos(ccl.valor)}`), ` · ${ccl.fuente} · ${fechaHora(ccl.obtenidoEn)}`))
    if (!resultadoPrecios?.cclNuevo && !actualizandoPrecios) pCcl.append(h('div', 'aviso', 'CCL no actualizado: es el último guardado.'))
  } else pCcl.append(h('div', 'error', 'Sin CCL.'))
  const pi = $('precios-info')
  vaciar(pi)
  if (actualizandoPrecios) pi.textContent = 'Actualizando precios…'
  else if (!datosPrecios?.actualizadoEn) pi.textContent = 'Todavía no hay precios.'
  else {
    pi.append(h('div', undefined, `Última actualización: ${fechaHora(datosPrecios.actualizadoEn)}`))
    if (!resultadoPrecios) pi.append(h('div', 'aviso', 'Datos guardados de una sesión anterior.'))
    if (!navigator.onLine) pi.append(h('div', 'aviso', 'Sin conexión.'))
    const cat = tickersPropios()
    const respaldo = cat.filter((t) => datosPrecios!.porTicker[t]?.fuente === 'data912')
    if (respaldo.length) pi.append(h('div', 'cap', `Desde data912 (respaldo): ${respaldo.join(', ')}`))
    const sin = cat.filter((t) => !datosPrecios!.porTicker[t])
    if (sin.length) pi.append(h('div', 'error', `Sin precio: ${sin.join(', ')}`))
  }
  $('fila-precios').textContent = actualizandoPrecios
    ? 'Actualizando…'
    : datosPrecios?.actualizadoEn
      ? `${fechaHora(datosPrecios.actualizadoEn)}${resultadoPrecios?.errores.length ? ' · con errores' : ''}`
      : 'Todavía no hay precios'
  const pe = $('precios-errores')
  vaciar(pe)
  if (resultadoPrecios?.errores.length) pe.append(h('ul', 'errores', ...resultadoPrecios.errores.map((e) => h('li', undefined, e))))

  // Historial (Tiingo) y CCL de fechas pasadas.
  const he = $('historial-estado')
  vaciar(he)
  const movs = lectura ? movimientosValidos(lectura.datos) : []
  $('fila-historial').textContent = 'Sin datos'
  if (!movs.length || !tiingo) he.textContent = 'Sin datos'
  else {
    const primera = movs[0].fecha // ordenados por fecha: la más vieja
    const hasta = tiingo.tanda || finMesAnterior(hoyISO())
    const propios = [...new Set([...tickersPropios(), SPY])]
    const cubre = (t: string) => !!historial.get(t)?.rangos.some((r) => r.desde <= primera && r.hasta >= hasta)
    const conCierres = (t: string) => (historial.get(t)?.cierres.length ?? 0) > 0
    const completos = propios.filter((t) => cubre(t) && conCierres(t)).length
    he.append(h('div', undefined, `Cierres hasta ${fechaAR(hasta)}: ${completos} de ${propios.length} papeles.`))
    $('fila-historial').textContent = `${completos} de ${propios.length} papeles${tiingo.cola.length ? ' · con pendientes' : ''}`
    if (tiingo.cola.length) {
      const prox = proximoLugar(tiingo, Date.now())
      const enCola = new Set(propios)
      const deTus = new Set(tiingo.cola.filter((p) => enCola.has(p.ticker)).map((p) => p.ticker)).size
      he.append(
        h('div', 'cap', `Pendientes: ${tiingo.cola.length} ${tiingo.cola.length === 1 ? 'pedido' : 'pedidos'} (${deTus} de tus papeles)${prox ? `; siguen desde las ${hora(prox)}` : avanzando ? '; pidiendo…' : ''}.`),
      )
    }
    const u = tiingo.ultimoEnvio
    if (u) {
      const c = (x: { pedidos: number; conDatos: number; vacios: number; conError: number }) =>
        `${x.pedidos} ${x.pedidos === 1 ? 'pedido' : 'pedidos'}: ${x.conDatos} con datos, ${x.vacios} ${x.vacios === 1 ? 'vacío' : 'vacíos'}, ${x.conError} con error`
      he.append(h('div', 'cap', `Último envío (${fechaHora(u.momento)}): ${c(u)}. De tus papeles: ${c(u.propios)}.`))
    }
    const vacios = propios.filter((t) => cubre(t) && !conCierres(t))
    if (vacios.length) he.append(h('div', 'error', `Tiingo no devolvió cierres de: ${vacios.join(', ')}`))
    const sinDatos = propios.filter((t) => tiingo!.sinDatos[t])
    if (sinDatos.length) he.append(h('div', 'error', `Tiingo no tiene: ${sinDatos.join(', ')}`))
    if (tiingo.ultimoError) he.append(h('div', 'error', `Último error de Tiingo (${fechaHora(tiingo.ultimoError.momento)}): ${tiingo.ultimoError.texto}`))
    const otros = erroresHistorial.filter((e) => e !== tiingo!.ultimoError?.texto)
    if (otros.length) he.append(h('ul', 'errores', ...otros.map((e) => h('li', undefined, e))))
  }
  const ce = $('ccl-historial-estado')
  vaciar(ce)
  if (cclHist?.serie.length) ce.append(h('div', undefined, `CCL de fechas pasadas: ArgentinaDatos, hasta ${fechaAR(cclHist.serie[cclHist.serie.length - 1][0])}.`))
  else if (movs.length) ce.append(h('div', undefined, 'CCL de fechas pasadas: interpolación entre los CCL de los movimientos.'))
  if (cclHist?.error) ce.append(h('div', 'error', cclHist.error))
}

// ---------- lectura del archivo ----------

async function intentarLeer(origen: 'inicio' | 'volver' | 'boton' | 'elegido') {
  if (carpeta) return intentarLeerCarpeta(origen)
  if (leyendo) return
  if (origen === 'volver' && Date.now() - ultimoIntentoLectura < 2000) return
  ultimoIntentoLectura = Date.now()
  pidePermiso = false
  if (!archivo.soportaAPI()) {
    if (origen === 'inicio' && !lectura) mensajeArchivo('Elegí la planilla .xlsx con el botón "Elegir archivo".')
    pintar()
    return
  }
  handle ??= await archivo.handleGuardado()
  if (!handle) {
    mensajeArchivo('Elegí la planilla .xlsx con el botón "Elegir archivo".')
    pintar()
    return
  }
  let permiso: archivo.EstadoPermiso
  try {
    permiso = await archivo.estadoPermiso(handle)
  } catch (e) {
    mensajeArchivo(`No se pudo consultar el permiso: ${textoError(e)}`, 'error')
    pintar()
    return
  }
  if (permiso === 'hay-que-pedir') {
    pidePermiso = true
    mensajeArchivo(`El navegador pide confirmar el acceso a "${handle.name}".`, 'aviso')
    pintar()
    return
  }
  if (permiso === 'denegado') {
    mensajeArchivo(`El acceso a "${handle.name}" está denegado. Elegí el archivo de nuevo.`, 'error')
    pintar()
    return
  }
  const hd = handle
  await leer(hd.name, () => archivo.leerArchivo(hd))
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
    errorLectura = ''
    const resumen = `${nueva.datos.movimientos.length} movimientos, ${nueva.datos.catalogo.length} papeles en el catálogo`
    if (nueva.diagnosticoRespaldo) {
      const restos = nueva.restosAlFinal
        ? ` El archivo tiene ${cantidad(nueva.restosAlFinal)} bytes de más al final: restos de una versión anterior que la app de edición no borró al guardar. Se leyó la versión nueva.`
        : ' read-excel-file no pudo descomprimirlo: copiá el diagnóstico y pasalo para corregir la causa.'
      mensajeArchivo(`Leído correctamente con el lector de respaldo (${resumen}).${restos}`, 'aviso')
      mostrarDiagnostico(nueva.diagnosticoRespaldo)
    } else {
      ocultarDiagnostico()
      mensajeArchivo(`Leído correctamente (${resumen}).`, 'ok')
    }
    recalcular()
    actualizarTodo()
  } catch (e) {
    const detalleError = e instanceof archivo.ErrorLectura ? e.message : textoError(e)
    errorLectura = `No se pudo leer "${nombre}": ${detalleError}.`
    mensajeArchivo(`${errorLectura} Se muestran los últimos datos leídos.`, 'error')
    if (e instanceof archivo.ErrorLectura) mostrarDiagnostico(e.diagnostico)
  } finally {
    leyendo = false
    pintar()
  }
}

/** Ajustes › Diagnóstico, con un enlace desde Planilla. */
function mostrarDiagnostico(texto: string) {
  $('diagnostico-texto').textContent = texto
  $('diagnostico-copiado').textContent = ''
  $('diagnostico').hidden = false
  $('diagnostico-vacio').hidden = true
  $('btn-ver-diagnostico').hidden = false
  $('fila-diagnostico').textContent = 'De la última lectura'
}

function ocultarDiagnostico() {
  $('diagnostico').hidden = true
  $('diagnostico-texto').textContent = ''
  $('diagnostico-vacio').hidden = false
  $('btn-ver-diagnostico').hidden = true
  $('fila-diagnostico').textContent = 'Sin diagnóstico'
}

async function copiarDiagnostico() {
  const pre = $('diagnostico-texto')
  const aviso = $('diagnostico-copiado')
  try {
    if (!navigator.clipboard?.writeText) throw new Error('portapapeles no disponible')
    await navigator.clipboard.writeText(pre.textContent ?? '')
    aviso.textContent = 'Copiado.'
  } catch {
    const sel = window.getSelection()
    const rango = document.createRange()
    rango.selectNodeContents(pre)
    sel?.removeAllRanges()
    sel?.addRange(rango)
    aviso.textContent = 'No se pudo copiar solo: el texto quedó seleccionado, copialo a mano.'
  }
}

async function permitir() {
  if (carpeta) return permitirCarpeta()
  if (!handle) return
  try {
    const p = await archivo.pedirPermiso(handle)
    if (p === 'concedido') await intentarLeer('boton')
    else {
      mensajeArchivo('No se concedió el acceso. Podés tocar "Permitir acceso" de nuevo o elegir el archivo otra vez.', 'error')
      pintar()
    }
  } catch (e) {
    mensajeArchivo(`No se pudo pedir el permiso: ${textoError(e)}`, 'error')
    pintar()
  }
}

// ---------- carpeta de datos ----------

/** Mensaje de un error propio (sin «Error:» adelante). */
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Archivos con un problema en su línea de control (no se escriben sin confirmar). */
const archivosConProblema = (): NombreArchivo[] => (carpeta && tablasLeidas ? ARCHIVOS.filter((n) => tablasLeidas!.control[n]?.length) : [])

function mensajeCarpeta(texto: string, clase = '') {
  const p = $('carpeta-mensaje')
  p.textContent = texto
  p.className = `mensaje ${clase}`.trim()
}

/** Usa una lectura de la carpeta como datos de la app. false si la carpeta no tiene archivos de la app. */
function aplicarCopia(c: carpetaApp.CopiaCarpeta, deAhora: boolean): boolean {
  copia = c
  const presentes = ARCHIVOS.filter((n) => c.archivos[n])
  carpetaVacia = !presentes.length
  if (carpetaVacia) {
    tablasLeidas = undefined
    return false
  }
  tablasLeidas = leerTablas(Object.fromEntries(presentes.map((n) => [n, decodificar(c.archivos[n]!.bytes)])))
  lectura = {
    nombreArchivo: c.carpeta,
    leidoEn: c.leidoEn,
    modificadoEn: Math.max(...presentes.map((n) => c.archivos[n]!.modificado)),
    datos: tablasLeidas.datos,
  }
  lecturaEsDeAhora = deAhora
  return true
}

const resumenDatos = (d: { movimientos: unknown[]; catalogo: unknown[] }) => `${d.movimientos.length} movimientos, ${d.catalogo.length} papeles en el catálogo`

async function intentarLeerCarpeta(origen: 'inicio' | 'volver' | 'boton' | 'elegido') {
  if (leyendo || guardando || !carpeta) return
  if (origen === 'volver' && Date.now() - ultimoIntentoLectura < 2000) return
  ultimoIntentoLectura = Date.now()
  pidePermiso = false
  const dir = carpeta
  let permiso: carpetaApp.EstadoPermiso
  try {
    permiso = await carpetaApp.estadoPermiso(dir)
  } catch (e) {
    mensajeCarpeta(`No se pudo consultar el permiso: ${textoError(e)}`, 'error')
    return pintar()
  }
  if (permiso === 'hay-que-pedir') {
    pidePermiso = true
    mensajeCarpeta(`El navegador pide confirmar el acceso a la carpeta "${dir.name}".`, 'aviso')
    return pintar()
  }
  if (permiso === 'denegado') {
    mensajeCarpeta(`El acceso a la carpeta "${dir.name}" está denegado. Elegila de nuevo.`, 'error')
    return pintar()
  }
  leyendo = true
  try {
    const c = await carpetaApp.leerCarpeta(dir, copia)
    errorLectura = ''
    if (aplicarCopia(c, true)) {
      mensajeCarpeta(`Leído correctamente (${resumenDatos(tablasLeidas!.tablas)}).`, 'ok')
      recalcular()
      actualizarTodo()
    } else mensajeCarpeta(`La carpeta "${dir.name}" todavía no tiene los archivos de la app: importá tu Excel en Ajustes › Importar desde Excel.`, 'aviso')
  } catch (e) {
    errorLectura = `No se pudo leer la carpeta "${dir.name}": ${textoError(e)}.`
    mensajeCarpeta(`${errorLectura} Se muestran los últimos datos leídos.`, 'error')
  } finally {
    leyendo = false
    pintar()
  }
}

/** «Permitir acceso»: un solo pedido para la carpeta entera (los 4 archivos y respaldo/). */
async function permitirCarpeta() {
  if (!carpeta) return
  try {
    const p = await carpetaApp.pedirPermiso(carpeta)
    if (p === 'concedido') await intentarLeerCarpeta('boton')
    else {
      mensajeCarpeta('No se concedió el acceso. Podés tocar "Permitir acceso" de nuevo o elegir la carpeta otra vez.', 'error')
      pintar()
    }
  } catch (e) {
    mensajeCarpeta(`No se pudo pedir el permiso: ${textoError(e)}`, 'error')
    pintar()
  }
}

async function elegirCarpeta() {
  try {
    const dir = await carpetaApp.elegirCarpeta()
    if (!dir) return
    carpeta = dir
    copia = undefined
    tablasLeidas = undefined
    await intentarLeerCarpeta('elegido')
  } catch (e) {
    mensajeCarpeta(`No se pudo elegir la carpeta: ${textoError(e)}`, 'error')
    pintar()
  }
}

/** Permiso de escritura para guardar (pide confirmar si hace falta: llamar desde un toque). */
async function asegurarPermiso(dir: FileSystemDirectoryHandle): Promise<boolean> {
  let p = await carpetaApp.estadoPermiso(dir)
  if (p === 'hay-que-pedir') p = await carpetaApp.pedirPermiso(dir)
  if (p !== 'concedido') throw new Error(`no hay permiso de escritura en la carpeta "${dir.name}"`)
  return true
}

/**
 * Guarda archivos de la app con el guardado seguro, uno por uno, y vuelve a
 * leer la carpeta. Devuelve los nombres de las copias de respaldo hechas.
 */
async function guardarArchivos(dir: FileSystemDirectoryHandle, cambios: [NombreArchivo, string | Uint8Array][]): Promise<string[]> {
  const copias: string[] = []
  const hechos: NombreArchivo[] = []
  try {
    for (const [n, texto] of cambios) {
      const bytes = typeof texto === 'string' ? new TextEncoder().encode(texto) : texto
      const r = await carpetaApp.guardarSeguro(dir, n, bytes, copia?.archivos[n])
      if (r.copia) copias.push(r.copia)
      hechos.push(n)
    }
  } catch (e) {
    const antes = hechos.length ? ` Ya se habían guardado: ${hechos.join(', ')}.` : ''
    if (e instanceof carpetaApp.ErrorCambioExterno) throw new Error(`${e.message}${antes} Se cargó la versión de la carpeta: revisala y volvé a intentar.`)
    throw new Error(`${e instanceof Error ? e.message : String(e)}${antes}`)
  } finally {
    // Siempre se relee: lo que quedó en la carpeta es lo que se muestra.
    try {
      aplicarCopia(await carpetaApp.leerCarpeta(dir, copia), true)
    } catch (e) {
      errorLectura = `No se pudo leer la carpeta "${dir.name}": ${textoError(e)}.`
    }
    recalcular()
  }
  return copias
}

const textoCopias = (copias: string[]) => (copias.length ? ` Antes se guardó una copia de cada archivo en ${carpetaApp.SUBCARPETA}/.` : '')

/** Ajustes › Carpeta de datos: «Guardar lo leído» en un archivo con problema en su línea de control. */
async function reescribir(n: NombreArchivo) {
  if (!carpeta || !tablasLeidas || guardando) return
  const problemas = (tablasLeidas.control[n] ?? []).map(textoProblema).join('; ')
  if (!confirm(`${n}: ${problemas}.\n\nSe vuelve a escribir con lo que se leyó (sin lo que está después de la línea de control). Antes se guarda una copia en ${carpetaApp.SUBCARPETA}/. ¿Seguir?`)) return
  guardando = true
  try {
    await asegurarPermiso(carpeta)
    const copias = await guardarArchivos(carpeta, [[n, textoArchivo(n, tablasLeidas.tablas)]])
    mensajeCarpeta(`${n} guardado y verificado.${textoCopias(copias)}`, 'ok')
  } catch (e) {
    mensajeCarpeta(mensajeDe(e), 'error')
  } finally {
    guardando = false
    pintar()
  }
}

function pintarCarpeta() {
  const soporta = carpetaApp.soportaCarpeta()
  $('carpeta-aviso-navegador').hidden = soporta
  const info = $('carpeta-info')
  vaciar(info)
  if (carpeta) {
    info.append(
      h('div', undefined, h('b', undefined, carpeta.name)),
      h('div', 'cap', pidePermiso ? 'Hay que permitir el acceso (un toque, para toda la carpeta).' : copia ? `Permiso de lectura y escritura · leída ${fechaHora(copia.leidoEn)}` : 'Permiso de lectura y escritura'),
    )
    if (copia && !lecturaEsDeAhora && !carpetaVacia) info.append(h('div', 'aviso', 'Mostrando la copia guardada de la última lectura.'))
  } else info.textContent = 'Todavía no elegiste la carpeta de datos: la app usa la planilla de Excel.'
  const lista = $('carpeta-archivos')
  vaciar(lista)
  if (carpeta && copia && !carpetaVacia) {
    lista.append(
      h(
        'div',
        'grp',
        ...ARCHIVOS.map((n) => {
          const m = copia!.archivos[n]
          const problemas = tablasLeidas?.control[n] ?? []
          const filas = m ? leerCSV(decodificar(m.bytes)).filas.length : 0
          const fila = h(
            'div',
            'row archivo',
            h(
              'span',
              't',
              h('b', undefined, n),
              h('small', undefined, m ? `${cantidad(filas)} ${filas === 1 ? 'fila' : 'filas'} · modificado ${fechaHora(m.modificado)}` : 'No está en la carpeta'),
              ...problemas.map((p) => h('span', 'error problema', `${textoProblema(p)}.`)),
              problemas.length
                ? h(
                    'span',
                    'botones',
                    h('button', { type: 'button', class: 'boton secundario', 'data-ir': 'respaldo' }, 'Restaurar una copia'),
                    h('button', { type: 'button', class: 'boton secundario', 'data-reescribir': n }, 'Guardar lo leído'),
                  )
                : null,
            ),
          )
          fila.dataset.archivo = n
          return fila
        }),
      ),
    )
    if (archivosConProblema().length) lista.append(h('p', 'cap', 'Un archivo con problemas en su línea de control no se escribe sin tu confirmación: restaurá una copia de respaldo o guardá lo que se leyó.'))
  }
  const btnElegir = $<HTMLButtonElement>('btn-elegir-carpeta')
  btnElegir.textContent = carpeta ? 'Elegir otra carpeta' : 'Elegir carpeta'
  btnElegir.disabled = !soporta
  $('btn-permitir-carpeta').hidden = !(carpeta && pidePermiso)
  $('btn-releer-carpeta').hidden = !carpeta
  $('btn-carpeta-inicio').hidden = !soporta
  // Fila del primer nivel.
  const conProblema = archivosConProblema()
  $('fila-carpeta').textContent = !soporta
    ? 'Este navegador no permite elegir carpetas'
    : !carpeta
      ? 'Sin elegir: la app usa la planilla de Excel'
      : pidePermiso
        ? `${carpeta.name} · hay que permitir el acceso`
        : carpetaVacia
          ? `${carpeta.name} · sin datos de la app`
          : conProblema.length
            ? `${carpeta.name} · revisar ${conProblema.join(', ')}`
            : copia
              ? `${carpeta.name} · leída ${fechaHora(copia.leidoEn)}`
              : carpeta.name
  $('ir-respaldo').hidden = !carpeta
  $('ir-planilla').hidden = !!carpeta
  // Errores y avisos de los datos, en la página de la fuente que se usa.
  const lugar = carpeta ? $('lugar-problemas-carpeta') : document.querySelector<HTMLElement>('[data-pag="planilla"]')!
  if ($('problemas-datos').parentElement !== lugar) lugar.append($('problemas-datos'))
  $('errores-titulo').textContent = carpeta ? 'Errores en los archivos' : 'Errores en la planilla'
}

// ---------- respaldo ----------

async function cargarRespaldo() {
  const lista = $('respaldo-lista')
  const msj = $('respaldo-mensaje')
  vaciar(lista)
  msj.textContent = ''
  msj.className = 'mensaje'
  if (!carpeta) return
  if (pidePermiso) {
    msj.textContent = 'Primero permití el acceso a la carpeta.'
    return
  }
  try {
    const copias = await carpetaApp.listarRespaldo(carpeta)
    if (!copias.length) {
      lista.append(h('p', 'cap', 'Todavía no hay copias.'))
      return
    }
    lista.append(
      h(
        'div',
        'grp',
        ...copias.map((c) =>
          h(
            'div',
            'row',
            h('span', 't', h('b', undefined, c.archivo), h('small', undefined, `${fechaHora(c.momento)} · ${c.nombre}`)),
            h('button', { type: 'button', class: 'boton secundario', 'data-restaurar': c.nombre }, 'Restaurar'),
          ),
        ),
      ),
    )
  } catch (e) {
    msj.textContent = `No se pudo leer ${carpetaApp.SUBCARPETA}/: ${textoError(e)}`
    msj.className = 'mensaje error'
  }
}

async function restaurar(nombre: string) {
  const c = carpetaApp.datosCopia(nombre)
  if (!carpeta || !c || guardando) return
  if (!confirm(`¿Volver a la copia de ${c.archivo} del ${fechaHora(c.momento)}?\n\nSe pierde lo que se guardó después. Antes se guarda una copia del archivo actual.`)) return
  guardando = true
  const msj = $('respaldo-mensaje')
  try {
    await asegurarPermiso(carpeta)
    // Los bytes exactos de la copia.
    const bytes = await carpetaApp.leerCopia(carpeta, nombre)
    const copias = await guardarArchivos(carpeta, [[c.archivo, bytes]])
    errorLectura = ''
    msj.textContent = `Se restauró ${c.archivo} (copia del ${fechaHora(c.momento)}) y se verificó.${textoCopias(copias)}`
    msj.className = 'mensaje ok'
    await cargarRespaldo().then(() => {
      msj.textContent = `Se restauró ${c.archivo} (copia del ${fechaHora(c.momento)}) y se verificó.${textoCopias(copias)}`
      msj.className = 'mensaje ok'
    })
  } catch (e) {
    msj.textContent = mensajeDe(e)
    msj.className = 'mensaje error'
  } finally {
    guardando = false
    pintar()
  }
}

// ---------- importar desde Excel ----------

/** Al abrir Importar: propone la planilla ya leída. */
async function prepararImportar() {
  if (!guardando) mensajeImportar('')
  if (!excelImportar || excelImportarEsGuardado) {
    excelImportar = carpeta ? await archivo.ultimaLectura() : lectura
    excelImportarEsGuardado = !!carpeta
  }
  pintarImportar()
}

function pintarImportar() {
  const origen = $('importar-origen')
  const resumen = $('importar-resumen')
  vaciar(origen)
  vaciar(resumen)
  const btn = $<HTMLButtonElement>('btn-importar')
  btn.disabled = !excelImportar || guardando || !carpetaApp.soportaCarpeta()
  if (!excelImportar) {
    origen.append(h('p', undefined, 'Elegí tu planilla de Excel.'))
    return
  }
  origen.append(
    h('div', 'grp', h('div', 'row', h('span', 't', h('b', undefined, excelImportar.nombreArchivo), h('small', undefined, `Leída ${fechaHora(excelImportar.leidoEn)}${excelImportarEsGuardado ? ' (la última planilla que leyó la app)' : ''}`)))),
  )
  const imp = importarPlanilla(excelImportar.datos, comisionParaImportar())
  const t = imp.tablas
  const kv = (k: string, v: string, id?: string) => h('div', 'kv', h('span', undefined, k), h('b', id ? { id } : undefined, v))
  resumen.append(
    h(
      'div',
      'resumen-importar',
      kv('Movimientos', cantidad(t.movimientos.length), 'importar-movimientos'),
      kv('Cambios de ratio (pasan a «Ratio»)', cantidad(imp.ratios)),
      kv('Papeles del catálogo', cantidad(t.catalogo.length), 'importar-catalogo'),
      kv(`Relleno (${excelImportar.datos.relleno?.length ? 'de la hoja «Relleno»' : 'lista fija'})`, cantidad(t.relleno.length)),
      kv('Comisión para cargas nuevas', `${numero(t.ajustes.comisionPct, 2)}%`),
      kv('Filas que no se importan', cantidad(imp.descartados.length), 'importar-descartados'),
    ),
  )
  if (imp.descartados.length)
    resumen.append(
      h('p', 'aviso', 'Estas filas tienen errores o datos incompletos (hoy tampoco cuentan en los cálculos). Corregilas en el Excel y volvé a importar, o cargalas después.'),
      h(
        'div',
        'scroll',
        h(
          'table',
          { id: 'tabla-descartados' },
          h('tr', undefined, ...['Fila', 'Ticker', 'Motivo'].map((x) => h('th', undefined, x))),
          ...imp.descartados.map((c) => h('tr', undefined, h('td', undefined, String(c.fila)), h('td', undefined, c.ticker || '—'), h('td', undefined, c.motivo || '—'))),
        ),
      ),
    )
  if (imp.papelesDescartados) resumen.append(h('p', 'aviso', `${imp.papelesDescartados} ${imp.papelesDescartados === 1 ? 'papel del catálogo no se importa' : 'papeles del catálogo no se importan'} (sin ticker o repetidos).`))
  resumen.append(
    h(
      'p',
      'aviso',
      carpeta && !carpetaVacia
        ? `Reemplaza los datos de la app en la carpeta "${carpeta.name}". Antes se guarda una copia de cada archivo en ${carpetaApp.SUBCARPETA}/.`
        : carpeta
          ? `Escribe los archivos de la app en la carpeta "${carpeta.name}".`
          : 'Al tocar Importar vas a elegir la carpeta de datos (por ejemplo, la de Syncthing).',
    ),
  )
}

/** La comisión que ya tiene la carpeta (si tiene ajustes.csv), o la inicial. */
const comisionParaImportar = () => (copia?.archivos['ajustes.csv'] && tablasLeidas ? tablasLeidas.tablas.ajustes.comisionPct : COMISION_INICIAL)

function mensajeImportar(texto: string, clase = '') {
  const p = $('importar-mensaje')
  p.textContent = texto
  p.className = `mensaje ${clase}`.trim()
}

async function elegirExcelImportar() {
  if (!archivo.soportaAPI()) return $('input-importar').click()
  try {
    const f = await archivo.elegirExcelParaImportar()
    if (f) await leerExcelImportar(f)
  } catch (e) {
    mensajeImportar(`No se pudo elegir el archivo: ${textoError(e)}`, 'error')
  }
}

async function leerExcelImportar(f: File) {
  mensajeImportar('Leyendo…')
  try {
    excelImportar = await archivo.procesarArchivo(f, false)
    excelImportarEsGuardado = false
    mensajeImportar(`Leído: ${resumenDatos(excelImportar.datos)}.`, 'ok')
  } catch (e) {
    mensajeImportar(`No se pudo leer "${f.name}": ${e instanceof archivo.ErrorLectura ? e.message : textoError(e)}.`, 'error')
  }
  pintarImportar()
}

/** Movimientos que usan los cálculos, sin el número de fila (para comparar Excel y archivos). */
const firmaMovimientos = (d: LecturaGuardada['datos']) => JSON.stringify(movimientosValidos(d).map(({ fila: _, ...m }) => m))

async function importar() {
  const excel = excelImportar
  if (!excel || guardando) return
  guardando = true
  pintarImportar()
  try {
    // Sin carpeta: se elige ahora (primero, para no perder el toque).
    if (!carpeta) {
      const dir = await carpetaApp.elegirCarpeta()
      if (!dir) return
      carpeta = dir
      copia = undefined
      tablasLeidas = undefined
      pidePermiso = false
    }
    const dir = carpeta
    await asegurarPermiso(dir)
    pidePermiso = false
    // Lo que hay ahora en la carpeta (si todavía no se leyó).
    if (!copia || copia.carpeta !== dir.name) aplicarCopia(await carpetaApp.leerCarpeta(dir, copia), true)
    // Si algo cambió en la carpeta desde la última lectura, no se escribe nada.
    const cambio = await carpetaApp.cambiados(dir, copia!)
    if (cambio.length) {
      aplicarCopia(await carpetaApp.leerCarpeta(dir, copia), true)
      recalcular()
      throw new Error(`${cambio.join(', ')} cambió en otro lado desde la última lectura: no se escribió nada. Se cargó la versión de la carpeta: revisala y volvé a intentar.`)
    }
    const presentes = ARCHIVOS.filter((n) => copia!.archivos[n])
    const conProblema = archivosConProblema()
    if (presentes.length) {
      const extra = conProblema.length ? `\n\nAtención: ${conProblema.map((n) => `${n} (${(tablasLeidas!.control[n] ?? []).map(textoProblema).join('; ')})`).join(', ')}.` : ''
      if (!confirm(`La carpeta "${dir.name}" ya tiene datos de la app (${presentes.join(', ')}). Se reemplazan con los del Excel; antes se guarda una copia de cada archivo en ${carpetaApp.SUBCARPETA}/.${extra}\n\n¿Importar?`)) return
    }
    const imp = importarPlanilla(excel.datos, comisionParaImportar())
    mensajeImportar('Importando…')
    // Primero catálogo, relleno y ajustes; movimientos al final.
    const orden: NombreArchivo[] = ['catalogo.csv', 'relleno.csv', 'ajustes.csv', 'movimientos.csv']
    const copias = await guardarArchivos(
      dir,
      orden.map((n) => [n, textoArchivo(n, imp.tablas)]),
    )
    errorLectura = ''
    // Verificación: los movimientos que usan los cálculos son los mismos que con el Excel.
    if (lectura && tablasLeidas && firmaMovimientos(lectura.datos) === firmaMovimientos(excel.datos)) {
      mensajeImportar(
        `Importado y verificado: ${cantidad(imp.tablas.movimientos.length)} movimientos (los mismos que usa el Excel, en el mismo orden), ${cantidad(imp.tablas.catalogo.length)} papeles y ${cantidad(imp.tablas.relleno.length)} de relleno.${textoCopias(copias)}`,
        'ok',
      )
      mensajeCarpeta(`Leído correctamente (${resumenDatos(tablasLeidas.tablas)}).`, 'ok')
    } else mensajeImportar('Se escribieron los archivos, pero al releerlos los movimientos no coinciden con los del Excel. Revisá Ajustes › Carpeta de datos y restaurá una copia si hace falta.', 'error')
    actualizarTodo()
  } catch (e) {
    mensajeImportar(`No se importó: ${mensajeDe(e)}`, 'error')
  } finally {
    guardando = false
    pintar()
    pintarImportar()
  }
}

// ---------- carga y edición de movimientos ----------

/** Hay carpeta con los archivos de la app: se puede cargar y editar. */
const puedeCargar = () => !!(carpeta && tablasLeidas && !carpetaVacia)

function contextoCarga(): ContextoCarga | null {
  if (!puedeCargar()) return null
  const l = tablasLeidas!
  const catalogo = new Map<string, PapelCarga>()
  for (const c of l.datos.catalogo) if (!c.conError && c.ticker && !catalogo.has(c.ticker)) catalogo.set(c.ticker, { ticker: c.ticker, empresa: c.empresa || c.ticker, ratio: c.ratio })
  return {
    hoy: hoyISO(),
    catalogo,
    movimientos: l.tablas.movimientos,
    validos: l.datos.movimientos.map((m) => !m.conError),
    precioCedear: (t, fecha) => {
      // Como en la valuación: precio (en acciones de hoy) ÷ ratio vigente en esa fecha × CCL de esa fecha.
      if (!modelo) return null
      const p = modelo.fuentes.precio(t, fecha)
      const ratio = modelo.catalogo.get(t)?.ratio
      const ccl = modelo.ccl(fecha)
      if (!p || !ratio || !ccl) return null
      const r = ratioEn(ratio, cambiosDeRatio(modelo.movs.filter((m) => m.ticker === t)), fecha)
      return r ? (p / r) * ccl : null
    },
    ccl: (fecha) => modelo?.ccl(fecha) ?? null,
  }
}

const comisionPct = () => tablasLeidas?.tablas.ajustes.comisionPct ?? COMISION_INICIAL

/**
 * Escribe archivos de la app con el guardado seguro: permiso (un toque, si
 * hace falta), nada cambió en la carpeta desde la última lectura,
 * confirmación si un archivo tiene problemas en su línea de control.
 * null = no se guardó (el usuario no confirmó).
 */
async function guardarEnCarpeta(armar: () => [NombreArchivo, string][]): Promise<string[] | null> {
  const dir = carpeta
  if (!dir || !tablasLeidas || !copia) throw new Error('No hay carpeta de datos con los archivos de la app.')
  if (guardando) throw new Error('Hay otro guardado en curso: esperá a que termine.')
  guardando = true
  try {
    await asegurarPermiso(dir)
    pidePermiso = false
    const cambio = await carpetaApp.cambiados(dir, copia)
    if (cambio.length) {
      aplicarCopia(await carpetaApp.leerCarpeta(dir, copia), true)
      recalcular()
      throw new Error(`${cambio.join(', ')} cambió en otro lado desde la última lectura: no se guardó nada. Se cargó la versión de la carpeta: revisá y volvé a guardar.`)
    }
    const archivos = armar()
    const l = tablasLeidas
    const bloqueados = archivos.map(([n]) => n).filter((n) => l.control[n]?.length)
    if (
      bloqueados.length &&
      !confirm(
        `${bloqueados.map((n) => `${n}: ${(l.control[n] ?? []).map(textoProblema).join('; ')}`).join('\n')}.\n\nAl guardar se vuelve a escribir sin lo que está después de la línea de control (antes se guarda una copia en ${carpetaApp.SUBCARPETA}/). ¿Guardar igual?`,
      )
    )
      return null
    const copias = await guardarArchivos(dir, archivos)
    errorLectura = ''
    return copias
  } finally {
    guardando = false
    pintar()
  }
}

const movimientosLeidos = () => tablasLeidas?.tablas.movimientos ?? []

async function guardarMovimiento(cambio: { mov?: MovApp; borrar?: string }): Promise<string | null> {
  const ctx = contextoCarga()
  if (!ctx) throw new Error('No hay carpeta de datos con los archivos de la app.')
  const anterior = ctx.movimientos.find((m) => m.id === (cambio.mov?.id ?? cambio.borrar))
  let ratios: CambioRatioCatalogo[] = []
  const copias = await guardarEnCarpeta(() => {
    // Con lo leído recién (si algo cambió, guardarEnCarpeta ya avisó).
    const c = contextoCarga()!
    ratios = ratioCatalogoTras(c, cambio)
    return archivosTras(tablasLeidas!, cambio, ratios)
  })
  if (copias === null) return null
  // Verificación: el cambio está en lo que se volvió a leer.
  const ahora = movimientosLeidos()
  const ok = cambio.borrar
    ? !ahora.some((m) => m.id === cambio.borrar)
    : JSON.stringify(ahora.find((m) => m.id === cambio.mov!.id)) === JSON.stringify(cambio.mov)
  if (!ok) throw new Error('Se escribió movimientos.csv, pero al releerlo el cambio no aparece igual. Revisá Ajustes › Carpeta de datos y restaurá una copia si hace falta.')
  actualizarTodo()
  const que = cambio.borrar ? `Borrado: ${resumenMov(anterior!)}` : `${anterior ? 'Guardado el cambio' : 'Guardado'}: ${resumenMov(cambio.mov!)}`
  const ratio = ratios.map((r) => ` Ratio de ${r.ticker} en el catálogo: ${r.antes ? numero(r.antes, 4) : '—'}:1 → ${numero(r.despues, 4)}:1.`).join('')
  return `${que}. Verificado.${ratio}`
}

const entornoCarga: EntornoCarga = {
  contexto: contextoCarga,
  comisionPct,
  cclSugerido: (fecha) => {
    const v = modelo?.ccl(fecha)
    return v ? { valor: v, origen: fecha >= hoyISO() ? 'de hoy' : 'de esa fecha' } : null
  },
  guardar: guardarMovimiento,
  agregarPapel: (ticker, alAgregar) => abrirFicha(entornoCatalogo, null, { nuevo: ticker, alGuardar: alAgregar }),
  alBorrar: (id) => {
    const ctx = contextoCarga()
    if (!ctx) return { errores: [], nota: '' }
    const nota = ratioCatalogoTras(ctx, { borrar: id })
      .map((r) => `El ratio de ${r.ticker} en el catálogo vuelve de ${r.antes ? numero(r.antes, 4) : '—'}:1 a ${numero(r.despues, 4)}:1.`)
      .join(' ')
    return { errores: erroresAlBorrar(ctx, id), nota }
  },
}

/**
 * Guardado seguro de archivos del catálogo, sectores o relleno. Después de
 * releer, comprueba que cada archivo quedó con las filas que se escribieron.
 */
async function guardarTablas(armar: (l: LecturaTablas) => [NombreArchivo, string][], que: string): Promise<string | null> {
  let escritos: [NombreArchivo, string][] = []
  const copias = await guardarEnCarpeta(() => (escritos = armar(tablasLeidas!)))
  if (copias === null) return null
  const l = tablasLeidas
  for (const [n, texto] of escritos) {
    const esperado = leerTablas({ [n]: texto }).crudas[n]
    if (!l || JSON.stringify(l.crudas[n]) !== JSON.stringify(esperado))
      throw new Error(`Se escribió ${n}, pero al releerlo el cambio no aparece igual. Revisá Ajustes › Carpeta de datos y restaurá una copia si hace falta.`)
  }
  invalidarCatalogo()
  actualizarTodo()
  return `${que}. Verificado.`
}

const entornoCatalogo: EntornoCatalogo = {
  lectura: () => (puedeCargar() ? tablasLeidas! : null),
  tenencia: (t) => {
    const ctx = contextoCarga()
    return ctx ? tenenciaEn(ctx.movimientos, ctx.validos, t, ctx.hoy) : 0
  },
  propios: () => tablasLeidas?.tablas.movimientos.map((m) => m.ticker).filter((t, i, a) => a.indexOf(t) === i) ?? [],
  guardar: guardarTablas,
  cambioRatio: (ticker) => {
    if (puedeCargar()) ir('carga', formularioMovimiento(entornoCarga, undefined, true, { ratioDe: ticker }))
  },
}

function abrirCarga(mov?: MovApp, dentro = false) {
  if (!puedeCargar()) return
  const contenido = formularioMovimiento(entornoCarga, mov, dentro)
  if (dentro) ir('carga', contenido)
  else abrir('carga', contenido)
}

/** Botón «Cargar», Ajustes › Movimientos y Ajustes › Carga. */
function pintarCarga() {
  const si = puedeCargar()
  $('btn-cargar').hidden = !si
  $('movs-app').hidden = !si
  $('movs-planilla').hidden = si
  const input = $<HTMLInputElement>('input-comision')
  input.disabled = !si
  if (document.activeElement !== input) input.value = numeroForm(comisionPct())
  if (!si) $('fila-comision').textContent = 'Se guarda en la carpeta de datos'
  else if (!$('fila-comision').dataset.mensaje) $('fila-comision').textContent = 'Para compras y ventas nuevas'
  if (!si) return
  const l = tablasLeidas!
  const linea = new Map(l.datos.movimientos.map((m, i) => [m.fila, i]))
  const errores = new Map<number, string[]>()
  for (const e of l.datos.errores) {
    if (e.hoja !== 'movimientos.csv' || !linea.has(e.fila)) continue
    const i = linea.get(e.fila)!
    errores.set(i, [...(errores.get(i) ?? []), `${e.columna}: ${e.mensaje}`])
  }
  pintarListaMovimientos(contextoCarga(), `${copia?.leidoEn}|${l.tablas.movimientos.length}`, errores)
}

async function guardarComision() {
  const input = $<HTMLInputElement>('input-comision')
  const fila = $('fila-comision')
  const v = leerNumeroForm(input.value)
  const decir = (texto: string, clase: string) => {
    fila.textContent = texto
    fila.className = clase
    fila.dataset.mensaje = '1'
  }
  if (v === null || Number.isNaN(v) || v < 0 || v >= 20) {
    decir('Tiene que ser un número entre 0 y 20.', 'error')
    input.value = numeroForm(comisionPct())
    return
  }
  if (v === comisionPct()) return
  try {
    const copias = await guardarEnCarpeta(() => [['ajustes.csv', ajustesConComision(tablasLeidas!, v)]])
    if (copias === null) decir('No se guardó.', '')
    else if (comisionPct() !== v) throw new Error('al releer ajustes.csv la comisión no es la guardada')
    else decir(`Guardada y verificada: ${numeroForm(v)}%. No cambia los movimientos ya cargados.`, 'mensaje ok')
  } catch (e) {
    decir(`No se guardó: ${mensajeDe(e)}`, 'error')
  }
  input.value = numeroForm(comisionPct())
}

// ---------- fuentes ----------

function actualizarTodo() {
  actualizarPreciosSiHaceFalta()
  avanzar()
}

function actualizarPreciosSiHaceFalta() {
  if (!lectura) return
  const clave = [...tickersAPedir(tickersPropios(), relleno().tickers)].sort().join(',')
  const viejo = !resultadoPrecios || Date.now() - resultadoPrecios.guardado.actualizadoEn > MIN_ENTRE_PRECIOS_MS
  if (clave !== tickersConsultados || viejo) actualizarPrecios()
}

let reintentoPrecios: ReturnType<typeof setTimeout> | undefined

/**
 * Pide precios de Movimientos, SPY y relleno, en orden aleatorio. Los que
 * Finnhub no respondió por su límite de 60 por minuto se vuelven a pedir una
 * vez, un minuto después (mientras tanto, se muestra lo que ya llegó).
 */
async function actualizarPrecios(solo?: string[]) {
  if (actualizandoPrecios || !lectura) return
  actualizandoPrecios = true
  ;($('btn-precios') as HTMLButtonElement).disabled = true
  pintarHojaArchivo()
  clearTimeout(reintentoPrecios)
  const pedir = solo ?? tickersAPedir(tickersPropios(), relleno().tickers)
  try {
    const r = await precios.actualizarPrecios(mezclar(pedir))
    // En el reintento se conservan los errores de la primera vuelta que siguen valiendo.
    resultadoPrecios = solo && resultadoPrecios ? { ...r, errores: [...resultadoPrecios.errores, ...r.errores] } : r
    datosPrecios = r.guardado
    if (!solo) {
      tickersConsultados = [...pedir].sort().join(',')
      if (r.porLimite.length) reintentoPrecios = setTimeout(() => actualizarPrecios(r.porLimite), precios.ESPERA_REINTENTO_MS)
    }
  } catch (e) {
    resultadoPrecios = undefined
    vaciar($('precios-errores'), h('ul', 'errores', h('li', undefined, `Error inesperado: ${textoError(e)}`)))
  } finally {
    actualizandoPrecios = false
    ;($('btn-precios') as HTMLButtonElement).disabled = false
    recalcular()
  }
}

/** Historial de Tiingo y CCL de fechas pasadas: lo que falte, de a poco. */
async function avanzar() {
  if (!lectura || avanzando) return
  const movs = movimientosValidos(lectura.datos)
  if (!movs.length) return
  avanzando = true
  const hoy = hoyISO()
  try {
    const [r] = await Promise.all([
      avanzarHistorial({
        tickers: tickersAPedir(tickersPropios(), relleno().tickers),
        relleno: relleno().tickers,
        primeraFecha: movs[0].fecha, // ordenados por fecha: la más vieja
        fechasOperacion: movs.filter((m) => m.operacion !== 'Dividendo').map((m) => m.fecha),
        cambiosRatio: Object.fromEntries(movs.filter(esCambioDeRatio).map((m) => [m.ticker, m.fecha])), // ordenados: queda la última
        hoy,
      }),
      actualizarCCLHistorial(sumarDias(finMesAnterior(hoy), -4)).then((c) => (cclHist = c)),
    ])
    tiingo = r.estado
    erroresHistorial = r.errores
    historial = await historiales()
  } catch (e) {
    erroresHistorial = [textoError(e)]
  } finally {
    avanzando = false
    recalcular()
  }
}

// ---------- inicio ----------

async function iniciar() {
  cargarPrefs()
  aplicarTema(prefs.tema)
  iniciarHoja((pagina) => {
    ir(pagina, { pagina })
    pintarHojaArchivo()
    if (pagina === 'respaldo') cargarRespaldo()
    if (pagina === 'importar') prepararImportar()
    if (pagina === 'catalogo') invalidarCatalogo()
    if (pagina === 'catalogo' || pagina === 'sectores' || pagina === 'relleno') pintarCatalogo()
    if (pagina === 'movimientos') {
      invalidarLista()
      pintarCarga()
    }
  })
  ocultarDiagnostico()
  registrarServiceWorker($('aviso-version'), $<HTMLButtonElement>('btn-actualizar-version'))
  const pie = $('pie-app')
  pie.textContent = `Compilada ${fechaHora(Date.parse(__FECHA_COMPILACION__))}. Las hojas se reconocen por sus títulos (en las primeras 10 filas). La app nunca modifica el Excel: escribe solo sus propios archivos, en la carpeta de datos.`
  versionServiceWorker().then((v) => {
    if (!v) return
    pie.textContent += ` Versión ${v}.`
    $('version-app').textContent = v
  })

  const conAPI = archivo.soportaAPI()
  $('archivo-aviso-navegador').hidden = conAPI
  const input = $<HTMLInputElement>('input-archivo')
  input.addEventListener('change', async () => {
    const file = input.files?.[0]
    input.value = '' // permite volver a elegir el mismo archivo después de editarlo
    if (file) await leer(file.name, () => archivo.procesarArchivo(file))
  })
  const elegir = async () => {
    if (!conAPI) {
      input.click()
      return
    }
    try {
      const hd = await archivo.elegirArchivo()
      if (!hd) return
      handle = hd
      await leer(hd.name, () => archivo.leerArchivo(hd))
    } catch (e) {
      mensajeArchivo(`No se pudo elegir el archivo: ${textoError(e)}`, 'error')
      pintar()
    }
  }
  $('btn-elegir').addEventListener('click', elegir)
  $('btn-elegir-inicio').addEventListener('click', elegir)
  $('btn-permitir').addEventListener('click', permitir)
  $('btn-permitir-hoja').addEventListener('click', permitir)
  $('btn-releer').addEventListener('click', () => intentarLeer('boton'))
  $('btn-precios').addEventListener('click', () => actualizarPrecios())
  $('btn-copiar-diagnostico').addEventListener('click', () => copiarDiagnostico())
  $('btn-ajustes').addEventListener('click', () => abrir('ajustes', { pagina: 'ajustes' }))
  // Carpeta de datos, respaldo e importación.
  $('btn-elegir-carpeta').addEventListener('click', elegirCarpeta)
  $('btn-carpeta-inicio').addEventListener('click', elegirCarpeta)
  $('btn-permitir-carpeta').addEventListener('click', permitirCarpeta)
  $('btn-releer-carpeta').addEventListener('click', () => intentarLeerCarpeta('boton'))
  $('btn-importar-elegir').addEventListener('click', elegirExcelImportar)
  $('btn-importar').addEventListener('click', importar)
  const inputImportar = $<HTMLInputElement>('input-importar')
  inputImportar.addEventListener('change', async () => {
    const f = inputImportar.files?.[0]
    inputImportar.value = ''
    if (f) await leerExcelImportar(f)
  })
  // Carga y edición de movimientos.
  $('btn-cargar').addEventListener('click', () => abrirCarga())
  $('btn-cargar-lista').addEventListener('click', () => abrirCarga(undefined, true))
  iniciarListaMovimientos(pintarCarga)
  iniciarListaCatalogo(pintarCatalogo)
  iniciarRelleno(entornoCatalogo)
  iniciarTeclado()
  $('btn-cat-agregar').addEventListener('click', () => abrirFicha(entornoCatalogo, null))
  $('btn-cat-pegar').addEventListener('click', () => ir('pegar', pegarVarios(entornoCatalogo)))
  $('input-comision').addEventListener('change', guardarComision)
  $('sheet').addEventListener('click', (e) => {
    const t = e.target as Element
    const mv = t.closest<HTMLElement>('[data-mov]')
    if (mv) {
      const m = movimientosLeidos().find((x) => x.id === mv.dataset.mov)
      if (m) abrirCarga(m, true)
    }
    const pp = t.closest<HTMLElement>('[data-papel]')
    if (pp && puedeCargar()) abrirFicha(entornoCatalogo, pp.dataset.papel!)
    const sc = t.closest<HTMLElement>('[data-sector]')
    if (sc && puedeCargar()) ir('sector', formularioSector(entornoCatalogo, sc.dataset.sector!))
    const re = t.closest<HTMLElement>('[data-reescribir]')
    if (re) reescribir(re.dataset.reescribir as NombreArchivo)
    const rs = t.closest<HTMLElement>('[data-restaurar]')
    if (rs) restaurar(rs.dataset.restaurar!)
  })
  // «Ver» en la franja de errores: Ajustes › Carpeta de datos (o Planilla); «‹» vuelve a Ajustes.
  $('btn-ver-errores').addEventListener('click', () => {
    abrir('ajustes', { pagina: 'ajustes' })
    const pagina = carpeta ? 'carpeta' : 'planilla'
    ir(pagina, { pagina })
    pintarHojaArchivo()
    requestAnimationFrame(() => ($('errores').hidden ? $(carpeta ? 'carpeta-archivos' : 'archivo-mensaje') : $('errores')).scrollIntoView({ block: 'start' }))
  })

  $('tema').addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-tema]')
    if (!b) return
    prefs.tema = b.dataset.tema as typeof prefs.tema
    aplicarTema(prefs.tema)
    guardarPrefs()
  })
  $('moneda').addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-moneda]')
    if (!b) return
    prefs.moneda = b.dataset.moneda as 'USD' | 'ARS'
    pintar()
    redibujar()
  })
  $('pestanas').addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-pestana]')
    if (!b) return
    prefs.pestana = b.dataset.pestana as Pestana
    window.scrollTo(0, 0)
    pintar()
  })
  $('orden').addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-orden]')
    if (!b) return
    prefs.orden = b.dataset.orden as typeof prefs.orden
    pintar()
  })
  document.querySelectorAll<HTMLInputElement>('.con-div').forEach((c) =>
    c.addEventListener('change', () => {
      prefs.conDiv = c.checked
      pintar()
    }),
  )
  $('lista-papeles').addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-ticker]')
    if (b && modelo) detalle(modelo, b.dataset.ticker!)
  })
  iniciarDeslizar(
    $('sheet'),
    () => (modelo && hojaAbierta?.startsWith('detalle-') ? hojaAbierta.slice(8) : null),
    () => (modelo ? ordenPapeles(modelo) : []),
    (t, dir) => detalle(modelo!, t, dir),
  )
  iniciarAnalisis(pintar)
  iniciarDividendos(pintar)

  // Mostrar enseguida lo último guardado.
  try {
    ;[lectura, datosPrecios, cclHist, historial, tiingo, carpeta] = await Promise.all([
      archivo.ultimaLectura(),
      precios.preciosGuardados(),
      cclHistorialGuardado(),
      historiales(),
      estadoTiingo(),
      carpetaApp.carpetaGuardada(),
    ])
    // Con carpeta de datos: la última lectura de la carpeta (si tiene los archivos de la app).
    const c = carpeta ? await carpetaApp.copiaGuardada() : undefined
    if (c && c.carpeta === carpeta?.name) aplicarCopia(c, false)
  } catch (e) {
    mensajeArchivo(`No se pudieron leer los datos guardados (IndexedDB): ${textoError(e)}`, 'error')
  }
  recalcular()

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    intentarLeer('volver')
    if (lectura && !leyendo) actualizarTodo()
  })
  window.addEventListener('online', () => pintarHojaArchivo())
  window.addEventListener('offline', () => pintarHojaArchivo())

  await intentarLeer('inicio')
  if (lectura && !resultadoPrecios && !actualizandoPrecios) actualizarTodo()
}

iniciar()
