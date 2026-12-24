// Ajustes › Catálogo (lista, ficha del papel, «Pegar varios»), Sectores y
// Relleno, con la carpeta de datos (etapa 4). Todo se guarda con el
// guardado seguro (main.ts); acá solo se arman los archivos nuevos.
import {
  borradorDe,
  buscarPaises,
  catalogoConPegados,
  catalogoTras,
  claveTexto,
  conMovimientos,
  pegarPapeles,
  pegarRelleno,
  rellenoBase,
  renombrarSector,
  sectores,
  textoRelleno,
  validarPapel,
  type BorradorPapel,
  type CampoPapel,
  type FilaPegada,
} from '../datos/catalogo'
import { numeroForm } from '../datos/movimientos'
import type { LecturaTablas, NombreArchivo } from '../datos/tablas'
import { $, h, vaciar, type Hijo } from './dom'
import { avisoFlotante, resumenMov } from './carga'
import { atras, encabezadoHoja, ir } from './hoja'
import { conSugerencias } from './sugerencias'

export interface EntornoCatalogo {
  lectura(): LecturaTablas | null
  /** CEDEARs de hoy. */
  tenencia(ticker: string): number
  /** Papeles de Movimientos (no cuentan como relleno). */
  propios(): string[]
  /** Guardado seguro de los archivos que arma `armar` (con lo leído recién). Texto del aviso, o null si no se guardó. */
  guardar(armar: (l: LecturaTablas) => [NombreArchivo, string][], que: string): Promise<string | null>
  /** Abre «Split o cambio de ratio» del papel (un nivel más adentro). */
  cambioRatio(ticker: string): void
}

const N0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const ratioTexto = (r: string | number) => `${typeof r === 'number' ? numeroForm(r) : r}:1`
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

// ---------- lista ----------

let clave = ''
let busqueda = ''

/** Ajustes › Catálogo con la carpeta: búsqueda y lista (solo se arma con la página abierta). */
export function pintarListaCatalogo(env: EntornoCatalogo, version: string, abierta: boolean) {
  const l = env.lectura()
  if (!l || !abierta) return
  const k = `${version}|${busqueda}`
  if (k === clave) return
  clave = k
  const filas = l.crudas['catalogo.csv'] ?? []
  const conError = new Set(l.datos.errores.filter((e) => e.hoja === 'catalogo.csv').map((e) => e.fila))
  const lineas = l.datos.catalogo.map((c) => c.fila)
  const q = claveTexto(busqueda)
  const items = filas
    .map((f, i) => ({ f, i, linea: lineas[i] }))
    .filter(({ f }) => !q || f.slice(0, 4).some((x) => claveTexto(x).includes(q)))
    .sort((a, b) => a.f[0].localeCompare(b.f[0]))
  $('cat-cuenta').textContent = q ? `${N0.format(items.length)} de ${N0.format(filas.length)} papeles` : `${N0.format(filas.length)} papeles`
  vaciar(
    $('cat-lista'),
    ...items.map(({ f, linea }) =>
      h(
        'button',
        { type: 'button', class: `row mov-fila${conError.has(linea) ? ' con-error' : ''}`, 'data-papel': f[0].trim().toUpperCase() },
        h('span', 't', h('b', undefined, f[0] || '(sin ticker)'), h('small', undefined, [f[1], f[2], f[3]].filter(Boolean).join(' · ') || '—')),
        h('span', 'r', f[4] ? ratioTexto(f[4]) : '—', conMovimientos(l, f[0].trim().toUpperCase()) ? h('small', undefined, `${N0.format(env.tenencia(f[0].trim().toUpperCase()))} CEDEARs`) : null),
      ),
    ),
    !items.length ? h('p', 'cap', q ? 'Ningún papel coincide.' : 'El catálogo está vacío.') : null,
  )
}

export function iniciarListaCatalogo(repintar: () => void) {
  $('cat-buscar').addEventListener('input', () => {
    busqueda = $<HTMLInputElement>('cat-buscar').value
    repintar()
  })
}
export const invalidarCatalogo = () => (clave = '')

// ---------- campos ----------

function armarCampo(id: string, etiqueta: Hijo, attrs: Record<string, string> = {}) {
  const input = h('input', { id, autocomplete: 'off', spellcheck: 'false', ...attrs })
  const caja = h('div', 'inp', input)
  const msj = h('div', { 'data-m': id })
  const sug = h('div', { class: 'sug', id: `${id}-sug`, hidden: true })
  const nodo = h('div', 'f', h('label', { for: id }, etiqueta), caja, sug, msj)
  return { input, caja, msj, sug, nodo }
}

/** Sector: lista con la cantidad de papeles, y «Agregar» si es nuevo. */
function sugerirSector(input: HTMLInputElement, sug: HTMLElement, lectura: () => LecturaTablas | null, alElegir: () => void) {
  conSugerencias(
    input,
    sug,
    (q) => {
      const l = lectura()
      const lista = l ? sectores(l) : []
      const k = claveTexto(q)
      const opciones = lista
        .filter((s) => !k || claveTexto(s.nombre).includes(k))
        .map((s) => ({ valor: s.nombre, contenido: [h('span', 'nombre', s.nombre), h('small', undefined, `${N0.format(s.papeles)} ${s.papeles === 1 ? 'papel' : 'papeles'}`)] }))
      const exacto = lista.some((s) => claveTexto(s.nombre) === k)
      if (k && !exacto) opciones.push({ valor: q.trim().replace(/\s+/g, ' '), contenido: [h('span', 'nombre', `Agregar «${q.trim()}»`), h('small', undefined, 'sector nuevo')] })
      return { opciones }
    },
    (v) => {
      input.value = v
      alElegir()
    },
  )
}

/** País: lista completa con búsqueda (inglés, español, abreviaturas); los ya usados arriba. */
function sugerirPais(input: HTMLInputElement, sug: HTMLElement, lectura: () => LecturaTablas | null, alElegir: () => void) {
  conSugerencias(
    input,
    sug,
    (q) => {
      const usados = [...new Set((lectura()?.crudas['catalogo.csv'] ?? []).map((f) => f[3]).filter(Boolean))]
      const r = buscarPaises(q, usados).slice(0, q.trim() ? 12 : 40)
      return {
        opciones: r.map((x) => ({ valor: x.pais.ingles, contenido: [h('span', 'nombre', x.pais.ingles), h('small', undefined, [x.coincide, x.usado ? 'ya usado' : ''].filter(Boolean).join(' · '))] })),
        vacio: h('div', 'msg e', 'No es un país de la lista.'),
      }
    },
    (v) => {
      input.value = v
      alElegir()
    },
  )
}

// ---------- ficha del papel ----------

/** La ficha abierta se actualiza con cada lectura (por ejemplo, después de un cambio de ratio). */
let refrescarFicha: (() => void) | null = null
export const refrescarAbiertos = () => refrescarFicha?.()

/**
 * Ficha de un papel: nuevo (`ticker` null; `nuevo`, el ticker propuesto) o
 * para editar. Al guardar vuelve un nivel; `alGuardar` recibe el ticker
 * (desde la carga, para elegirlo).
 */
export function fichaPapel(env: EntornoCatalogo, ticker: string | null, opciones: { nuevo?: string; alGuardar?: (ticker: string) => void } = {}): Hijo[] {
  const original = ticker
  const vacio: BorradorPapel = { ticker: opciones.nuevo ?? '', empresa: '', sector: '', pais: '', ratio: '' }
  let base: BorradorPapel = (original && env.lectura() && borradorDe(env.lectura()!, original)) || vacio
  let guardando = false
  let tocado = false

  const fT = armarCampo('papel-ticker', 'Ticker', { autocapitalize: 'characters' })
  const fE = armarCampo('papel-empresa', 'Empresa')
  const fS = armarCampo('papel-sector', 'Sector', { placeholder: 'Elegí o escribí uno nuevo' })
  const fP = armarCampo('papel-pais', 'País', { placeholder: 'En inglés o en español' })
  const fR = armarCampo('papel-ratio', 'Ratio (CEDEARs por acción)', { inputmode: 'decimal', placeholder: 'Por ejemplo, 10 o 10:1' })
  const campos: Record<keyof BorradorPapel, ReturnType<typeof armarCampo>> = { ticker: fT, empresa: fE, sector: fS, pais: fP, ratio: fR }
  const notaTicker = h('div', { class: 'msg i', id: 'papel-ticker-nota', hidden: true }, 'Tiene movimientos: el ticker no se cambia.')
  fT.nodo.insertBefore(notaTicker, fT.msj)
  const general = h('div', { 'data-m': 'general' })
  const info = h('div', { id: 'papel-info' })
  const mensajeFinal = h('p', { class: 'mensaje', id: 'papel-mensaje', role: 'status' })
  const btnGuardar = h('button', { type: 'button', class: 'boton', id: 'papel-guardar' }, original ? 'Guardar' : 'Agregar al catálogo')
  const btnBorrar = original ? h('button', { type: 'button', class: 'boton peligro', id: 'papel-borrar' }, 'Borrar del catálogo') : null

  const leer = (): BorradorPapel => ({ ticker: fT.input.value, empresa: fE.input.value, sector: fS.input.value, pais: fP.input.value, ratio: fR.input.value })
  const poner = (b: BorradorPapel) => {
    for (const k of Object.keys(campos) as (keyof BorradorPapel)[]) campos[k].input.value = b[k]
  }

  function refrescar(completo: boolean) {
    const l = env.lectura()
    if (!l) return null
    const b = leer()
    const r = validarPapel(b, l, original, completo)
    const conMovs = !!original && conMovimientos(l, original)
    fT.input.readOnly = conMovs
    notaTicker.hidden = !conMovs
    // Un papel con cambios de ratio: el ratio nuevo se carga con «Cambio de ratio».
    const cambios = original ? l.tablas.movimientos.filter((m) => m.ticker === original && m.operacion === 'Ratio') : []
    if (original && cambios.length && b.ratio.trim() !== base.ratio.trim())
      r.mensajes.push({ campo: 'ratio', tipo: 'aviso', texto: 'Para un split o cambio de ratio nuevo usá «Split o cambio de ratio» (así la tenencia queda bien). Acá solo se corrige el ratio del catálogo.' })
    const textoDe = (c: CampoPapel) => r.mensajes.filter((m) => m.campo === c).map((m) => h('div', `msg ${m.tipo === 'error' ? 'e' : 'w'}`, m.texto))
    for (const [k, f] of Object.entries(campos)) {
      vaciar(f.msj, ...textoDe(k as CampoPapel))
      f.caja.classList.toggle('bad', r.mensajes.some((m) => m.campo === k && m.tipo === 'error'))
    }
    vaciar(general, ...textoDe('general'))
    if (mensajeFinal.dataset.revisar && !r.mensajes.some((m) => m.tipo === 'error')) {
      mensajeFinal.textContent = ''
      delete mensajeFinal.dataset.revisar
    }
    // Tenencia, cambio de ratio y movimientos de cambio de ratio ya cargados.
    if (original) {
      const tenencia = env.tenencia(original)
      vaciar(
        info,
        h('div', 'sec', 'Split o cambio de ratio'),
        h('p', 'cap', conMovs ? `Hoy tenés ${N0.format(tenencia)} CEDEARs.` : 'Sin movimientos.', ' Guarda el movimiento (con los CEDEARs recibidos: más, 0 o menos en un reverse split) y actualiza el ratio del catálogo en el mismo guardado.'),
        cambios.length
          ? h(
              'div',
              'grp',
              ...cambios.map((m) =>
                h('button', { type: 'button', class: 'row mov-fila', 'data-mov': m.id }, h('span', 't', h('b', undefined, `${m.fecha.split('-').reverse().join('/')}`), h('small', undefined, resumenMov(m))), h('span', 'gt', '›')),
              ),
            )
          : null,
        h('div', 'botones', h('button', { type: 'button', class: 'boton secundario', id: 'papel-cambio-ratio', disabled: tenencia <= 0 }, 'Split o cambio de ratio')),
        tenencia <= 0 ? h('p', 'cap', 'Hace falta tener CEDEARs del papel.') : null,
      )
      if (btnBorrar) {
        btnBorrar.disabled = conMovs
        btnBorrar.title = conMovs ? 'Tiene movimientos: no se puede borrar.' : ''
      }
    }
    return r
  }

  // Con cada lectura: si la fila del papel cambió (por un cambio de ratio o en la carpeta), se recarga.
  refrescarFicha = () => {
    const l = env.lectura()
    if (!l || !original) return void refrescar(false)
    const ahora = borradorDe(l, original)
    if (!ahora) {
      mensajeFinal.textContent = `${original} ya no está en el catálogo.`
      mensajeFinal.className = 'mensaje error'
      btnGuardar.disabled = true
      return
    }
    if (JSON.stringify(ahora) !== JSON.stringify(base)) {
      if (tocado) {
        mensajeFinal.textContent = 'El papel cambió en el catálogo: se cargó lo guardado.'
        mensajeFinal.className = 'mensaje'
      }
      base = ahora
      tocado = false
      poner(base)
    }
    refrescar(false)
  }

  fT.input.addEventListener('input', () => {
    const p = fT.input.selectionStart
    fT.input.value = fT.input.value.toUpperCase()
    fT.input.setSelectionRange(p, p)
  })
  for (const f of Object.values(campos))
    f.input.addEventListener('input', () => {
      tocado = true
      refrescar(false)
    })
  sugerirSector(fS.input, fS.sug, env.lectura, () => {
    tocado = true
    refrescar(false)
    fP.input.focus()
  })
  sugerirPais(fP.input, fP.sug, env.lectura, () => {
    tocado = true
    refrescar(false)
    fR.input.focus()
  })
  info.addEventListener('click', (e) => {
    if ((e.target as Element).closest('#papel-cambio-ratio') && original) env.cambioRatio(original)
  })

  const fallo = (e: unknown) => {
    mensajeFinal.textContent = mensaje(e)
    mensajeFinal.className = 'mensaje error'
  }
  const ocupado = (si: boolean) => {
    guardando = si
    btnGuardar.disabled = si
    if (btnBorrar) btnBorrar.disabled = si || (!!original && !!env.lectura() && conMovimientos(env.lectura()!, original))
  }

  btnGuardar.addEventListener('click', async () => {
    if (guardando) return
    const r = refrescar(true)
    if (!r) return fallo(new Error('No hay carpeta de datos con los archivos de la app.'))
    if (!r.papel) {
      mensajeFinal.textContent = 'Revisá los campos marcados.'
      mensajeFinal.className = 'mensaje error'
      mensajeFinal.dataset.revisar = '1'
      return
    }
    const p = r.papel
    ocupado(true)
    mensajeFinal.textContent = 'Guardando…'
    mensajeFinal.className = 'mensaje'
    try {
      const texto = await env.guardar(
        (l) => [['catalogo.csv', catalogoTras(l, { papel: p, original })]],
        `${original ? 'Guardado el cambio' : 'Agregado al catálogo'}: ${p.ticker} · ${p.empresa} · ${p.sector} · ${p.pais} · ${ratioTexto(p.ratio)}`,
      )
      if (texto === null) {
        mensajeFinal.textContent = 'No se guardó.'
        return
      }
      refrescarFicha = null
      avisoFlotante(texto)
      atras()
      opciones.alGuardar?.(p.ticker)
    } catch (e) {
      fallo(e)
    } finally {
      ocupado(false)
    }
  })
  btnBorrar?.addEventListener('click', async () => {
    const l = env.lectura()
    if (guardando || !original || !l) return
    if (conMovimientos(l, original)) return fallo(new Error(`${original} tiene movimientos: no se puede borrar.`))
    if (!confirm(`¿Borrar ${original} del catálogo?\n\n${base.empresa} · ${base.sector} · ${base.pais} · ${ratioTexto(base.ratio)}\n\nAntes se guarda una copia de catalogo.csv en respaldo/.`)) return
    ocupado(true)
    try {
      const texto = await env.guardar((l) => [['catalogo.csv', catalogoTras(l, { borrar: original })]], `Borrado del catálogo: ${original}`)
      if (texto === null) mensajeFinal.textContent = 'No se borró.'
      else {
        refrescarFicha = null
        avisoFlotante(texto)
        atras()
      }
    } catch (e) {
      fallo(e)
    } finally {
      ocupado(false)
    }
  })

  poner(base)
  refrescar(false)
  return [
    encabezadoHoja(original ? original : 'Agregar papel', original ? base.empresa : 'Al catálogo'),
    h('div', 'form-mov', fT.nodo, fE.nodo, fS.nodo, fP.nodo, fR.nodo, general, mensajeFinal, h('div', 'botones pie-form', btnBorrar, btnGuardar), info),
  ]
}

// ---------- pegar varios ----------

export function pegarVarios(env: EntornoCatalogo): Hijo[] {
  const texto = h('textarea', { id: 'pegar-texto', rows: '8', spellcheck: 'false', placeholder: 'NVDA\tNVIDIA\tTecnología\tUnited States\t24' })
  const vista = h('div', { id: 'pegar-vista' })
  const mensajeFinal = h('p', { class: 'mensaje', id: 'pegar-mensaje', role: 'status' })
  const btn = h('button', { type: 'button', class: 'boton', id: 'pegar-guardar', disabled: true }, 'Agregar')
  let filas: FilaPegada[] = []
  let guardando = false

  const mostrar = () => {
    const l = env.lectura()
    filas = l && texto.value.trim() ? pegarPapeles(texto.value, l) : []
    const ok = filas.filter((f) => f.papel)
    const mal = filas.length - ok.length
    vaciar(
      vista,
      filas.length ? h('p', 'cap', `${N0.format(ok.length)} para agregar${mal ? `, ${N0.format(mal)} con error (no se agregan)` : ''}.`) : null,
      ...filas.map((f) =>
        h(
          'div',
          { class: `pegada${f.papel ? '' : ' con-error'}`, 'data-linea': String(f.linea) },
          h('div', 'pegada-l', h('span', 'cap', `Línea ${f.linea}`), h('b', undefined, f.papel ? `${f.papel.ticker} · ${f.papel.empresa}` : f.campos.join(' · ')), f.papel ? h('small', undefined, `${f.papel.sector} · ${f.papel.pais} · ${ratioTexto(f.papel.ratio)}`) : null),
          ...f.errores.map((e) => h('div', 'msg e', e)),
          ...f.avisos.map((a) => h('div', 'msg w', a)),
        ),
      ),
    )
    btn.textContent = ok.length ? `Agregar ${N0.format(ok.length)} ${ok.length === 1 ? 'papel' : 'papeles'}` : 'Agregar'
    btn.disabled = guardando || !ok.length
  }
  texto.addEventListener('input', mostrar)
  btn.addEventListener('click', async () => {
    const ok = filas.filter((f) => f.papel)
    if (guardando || !ok.length) return
    guardando = true
    btn.disabled = true
    mensajeFinal.textContent = 'Guardando…'
    mensajeFinal.className = 'mensaje'
    try {
      const txt = await env.guardar(
        (l) => {
          // Con lo leído recién: si algo cambió, se vuelve a validar.
          const otra = pegarPapeles(texto.value, l)
          if (otra.filter((f) => f.papel).length !== ok.length) throw new Error('El catálogo cambió: revisá la vista previa y volvé a tocar «Agregar».')
          return [['catalogo.csv', catalogoConPegados(l, otra)]]
        },
        `Agregados al catálogo: ${ok.map((f) => f.papel!.ticker).join(', ')}`,
      )
      if (txt === null) mensajeFinal.textContent = 'No se guardó.'
      else {
        avisoFlotante(txt)
        atras()
      }
    } catch (e) {
      mensajeFinal.textContent = mensaje(e)
      mensajeFinal.className = 'mensaje error'
      mostrar()
    } finally {
      guardando = false
      mostrar()
    }
  })
  return [
    encabezadoHoja('Pegar varios', 'Al catálogo'),
    h(
      'div',
      'form-mov',
      h('p', 'cap', 'Un papel por línea: Ticker, Empresa, Sector, País, Ratio. Separados por tabulación (al copiar de Excel o de Hojas de cálculo), por «;» o por comas. Un país que no se reconoce es error; un sector nuevo, aviso.'),
      h('div', 'f', h('label', { for: 'pegar-texto' }, 'Papeles'), h('div', 'inp area', texto)),
      vista,
      mensajeFinal,
      h('div', 'botones pie-form', btn),
    ),
  ]
}

// ---------- sectores ----------

/** Ajustes › Sectores: cada sector con la cantidad de papeles. */
export function pintarSectores(env: EntornoCatalogo) {
  const l = env.lectura()
  if (!l) return
  const lista = sectores(l)
  vaciar(
    $('sectores-lista'),
    ...lista.map((s) =>
      h('button', { type: 'button', class: 'row', 'data-sector': s.nombre }, h('span', 't', h('b', undefined, s.nombre)), h('span', 'v', `${N0.format(s.papeles)} ${s.papeles === 1 ? 'papel' : 'papeles'}`), h('span', 'gt', '›')),
    ),
    !lista.length ? h('p', 'cap', 'Todavía no hay sectores en el catálogo.') : null,
  )
}

/** Renombrar un sector o unirlo a otro (si el nombre nuevo ya existe). */
export function formularioSector(env: EntornoCatalogo, nombre: string): Hijo[] {
  const l0 = env.lectura()
  const actual = l0 ? sectores(l0).find((s) => claveTexto(s.nombre) === claveTexto(nombre)) : undefined
  const f = armarCampo('sector-nombre', 'Nombre nuevo')
  f.input.value = nombre
  const nota = h('div', { id: 'sector-nota' })
  const mensajeFinal = h('p', { class: 'mensaje', id: 'sector-mensaje', role: 'status' })
  const btn = h('button', { type: 'button', class: 'boton', id: 'sector-guardar' }, 'Guardar')
  let guardando = false
  sugerirSector(f.input, f.sug, env.lectura, () => refrescar())

  const refrescar = () => {
    const l = env.lectura()
    const nuevo = f.input.value.trim().replace(/\s+/g, ' ')
    if (!l || !nuevo) {
      vaciar(nota, h('div', 'msg e', 'Falta el nombre.'))
      return null
    }
    const otro = sectores(l).find((s) => claveTexto(s.nombre) === claveTexto(nuevo) && claveTexto(s.nombre) !== claveTexto(nombre))
    vaciar(
      nota,
      nuevo === nombre ? h('div', 'msg i', 'Escribí el nombre nuevo, o el de otro sector para unirlos.') : otro ? h('div', 'msg w', `Ya existe «${otro.nombre}» (${N0.format(otro.papeles)}): se unen en «${otro.nombre}».`) : null,
    )
    btn.textContent = otro ? 'Unir' : 'Renombrar'
    return { nuevo, otro }
  }
  f.input.addEventListener('input', refrescar)
  btn.addEventListener('click', async () => {
    const r = refrescar()
    if (guardando || !r || r.nuevo === nombre) return
    const l = env.lectura()!
    const papeles = renombrarSector(l, nombre, r.nuevo).papeles
    const pregunta = r.otro
      ? `¿Unir «${nombre}» con «${r.otro.nombre}»?\n\nLos ${N0.format(papeles)} papeles de «${nombre}» pasan a «${r.otro.nombre}».`
      : `¿Renombrar «${nombre}» a «${r.nuevo}»?\n\nCambia ${N0.format(papeles)} ${papeles === 1 ? 'papel' : 'papeles'}.`
    if (!confirm(`${pregunta}\n\nAntes se guarda una copia de catalogo.csv en respaldo/.`)) return
    guardando = true
    btn.disabled = true
    mensajeFinal.textContent = 'Guardando…'
    mensajeFinal.className = 'mensaje'
    try {
      const txt = await env.guardar(
        (l) => [['catalogo.csv', renombrarSector(l, nombre, r.nuevo).texto]],
        r.otro ? `Unidos: «${nombre}» en «${r.otro.nombre}» (${N0.format(papeles)} papeles)` : `Renombrado: «${nombre}» a «${r.nuevo}» (${N0.format(papeles)} ${papeles === 1 ? 'papel' : 'papeles'})`,
      )
      if (txt === null) mensajeFinal.textContent = 'No se guardó.'
      else {
        avisoFlotante(txt)
        atras()
      }
    } catch (e) {
      mensajeFinal.textContent = mensaje(e)
      mensajeFinal.className = 'mensaje error'
    } finally {
      guardando = false
      btn.disabled = false
    }
  })
  refrescar()
  return [
    encabezadoHoja(nombre, actual ? `${N0.format(actual.papeles)} ${actual.papeles === 1 ? 'papel' : 'papeles'}` : 'Sector'),
    h('div', 'form-mov', h('p', 'cap', 'Mayúsculas y tildes no cuentan como diferencia. Con el nombre de otro sector, se unen.'), f.nodo, nota, mensajeFinal, h('div', 'botones pie-form', btn)),
  ]
}

// ---------- relleno ----------

/** Ajustes › Relleno con la carpeta: lista con «Quitar», agregar y pegar varios. */
export function pintarRelleno(env: EntornoCatalogo) {
  const l = env.lectura()
  if (!l) return
  const { tickers, fija } = rellenoBase(l)
  $('relleno-base').textContent = fija
    ? 'Sin relleno.csv: se usa la lista fija de la app. Al agregar o quitar uno se crea relleno.csv con esa lista y el cambio.'
    : `${N0.format(tickers.length)} tickers en relleno.csv.`
  const propios = new Set(env.propios())
  vaciar(
    $('relleno-chips'),
    ...tickers.map((t) => h('span', `chip-q${propios.has(t) ? ' propio' : ''}`, t, h('button', { type: 'button', 'data-quitar': t, 'aria-label': `Quitar ${t}` }, '×'))),
  )
}

export function iniciarRelleno(env: EntornoCatalogo) {
  const mensajeR = $('relleno-mensaje')
  const decir = (t: string, clase = 'mensaje') => {
    mensajeR.textContent = t
    mensajeR.className = clase
  }
  let guardando = false
  const guardar = async (armar: (actuales: string[]) => string[], que: string) => {
    if (guardando) return false
    guardando = true
    decir('Guardando…')
    try {
      const txt = await env.guardar((l) => [['relleno.csv', textoRelleno(armar(rellenoBase(l).tickers))]], que)
      if (txt === null) decir('No se guardó.')
      else decir(txt, 'mensaje ok')
      return txt !== null
    } catch (e) {
      decir(mensaje(e), 'mensaje error')
      return false
    } finally {
      guardando = false
    }
  }
  const vista = () => {
    const l = env.lectura()
    const txt = $<HTMLTextAreaElement>('relleno-texto').value
    const r = l && txt.trim() ? pegarRelleno(txt, rellenoBase(l).tickers, env.propios()) : null
    vaciar(
      $('relleno-vista'),
      r?.nuevos.length ? h('div', 'msg i', `Para agregar: ${r.nuevos.join(', ')}.`) : null,
      ...(r?.errores ?? []).map((e) => h('div', 'msg e', e)),
      ...(r?.avisos ?? []).map((a) => h('div', 'msg w', a)),
    )
    const b = $<HTMLButtonElement>('relleno-agregar')
    b.disabled = !r?.nuevos.length
    b.textContent = r?.nuevos.length ? `Agregar ${N0.format(r.nuevos.length)}` : 'Agregar'
    return r
  }
  $('relleno-texto').addEventListener('input', vista)
  $('relleno-agregar').addEventListener('click', async () => {
    const r = vista()
    if (!r?.nuevos.length) return
    const nuevos = r.nuevos
    if (await guardar((a) => [...a, ...nuevos.filter((t) => !a.includes(t))], `Agregados al relleno: ${nuevos.join(', ')}`)) {
      $<HTMLTextAreaElement>('relleno-texto').value = ''
      vista()
    }
  })
  $('relleno-chips').addEventListener('click', async (e) => {
    const t = (e.target as Element).closest<HTMLElement>('[data-quitar]')?.dataset.quitar
    if (!t) return
    if (!confirm(`¿Quitar ${t} del relleno?\n\nAntes se guarda una copia de relleno.csv en respaldo/.`)) return
    await guardar((a) => a.filter((x) => x !== t), `Quitado del relleno: ${t}`)
  })
}

/** Para abrir desde main (un nivel más adentro). */
export const abrirFicha = (env: EntornoCatalogo, ticker: string | null, opciones?: Parameters<typeof fichaPapel>[2]) => ir('papel', fichaPapel(env, ticker, opciones))
