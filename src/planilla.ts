// Lectura y validación de la planilla, en el formato del usuario
// (docs/especificacion.md, sección 3). Cada hoja se reconoce por sus
// títulos (en las primeras 10 filas), no por su nombre. Funciones puras (sin DOM).

export type Celda = string | number | boolean | Date | null | undefined
export type Hoja = Celda[][]

export interface ErrorPlanilla {
  hoja: string
  /** Número de fila como se ve en Excel (1 = encabezados). 0 si no aplica. */
  fila: number
  /** Letra y nombre de la columna, p. ej. "D (Cantidad)". Vacío si no aplica. */
  columna: string
  mensaje: string
}

export type Operacion = 'Compra' | 'Venta' | 'Dividendo'

export interface Movimiento {
  fila: number
  fecha: string | null // ISO yyyy-mm-dd
  operacion: Operacion | null
  ticker: string | null
  cantidad: number | null
  /** Precio de cada CEDEAR en pesos (Compra y Venta). */
  precio: number | null
  /** Monto ARS = Precio × Cantidad. */
  montoARS: number | null
  comisionARS: number | null
  ccl: number | null
  /** Dividendo USD (solo dividendos). */
  montoUSD: number | null
  conError: boolean
  /** Split o cambio de ratio (operación «Ratio»): Compra a cero, con cualquier cantidad entera. */
  ratio?: boolean
  /** Solo Ratio: el ratio del CEDEAR después del cambio, si se conoce. */
  ratioNuevo?: number | null
}

export interface ItemCatalogo {
  fila: number
  ticker: string | null
  empresa: string
  sector: string
  pais: string
  ratio: number | null
  conError: boolean
}

/**
 * Control de una fila (o de un rango de filas vacías) de movimientos, sin
 * montos: qué se leyó y si se usa o se descarta, con el motivo.
 */
export interface FilaControl {
  /** Fila real; `hasta` > `fila` en un rango de filas ignoradas. */
  fila: number
  hasta: number
  ticker: string
  cantidad: number | null
  estado: 'usada' | 'descartada' | 'ignorada'
  motivo: string
}

export interface DatosPlanilla {
  movimientos: Movimiento[]
  catalogo: ItemCatalogo[]
  errores: ErrorPlanilla[]
  /** Una entrada por fila de movimientos (las vacías, agrupadas por rango). */
  control: FilaControl[]
  /** Tickers de la hoja «Relleno»; null si no hay hoja con ese título. */
  relleno: string[] | null
}

/** Sin tildes, minúsculas, espacios simples. */
export function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function letraColumna(indice: number): string {
  let n = indice + 1
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function vacia(c: Celda): boolean {
  return c === null || c === undefined || (typeof c === 'string' && c.trim() === '')
}

/** Texto para mostrar una celda tal como vino. */
export function celdaATexto(c: Celda): string {
  if (vacia(c)) return ''
  if (c instanceof Date) {
    const iso = fechaDesdeDate(c)
    return iso ? iso.split('-').reverse().join('/') : String(c)
  }
  return String(c)
}

// ---------- Fechas ----------

function isoValida(a: number, m: number, d: number): string | null {
  if (!Number.isInteger(a) || !Number.isInteger(m) || !Number.isInteger(d)) return null
  if (a < 1900 || a > 2200 || m < 1 || m > 12 || d < 1) return null
  const diasMes = new Date(Date.UTC(a, m, 0)).getUTCDate()
  if (d > diasMes) return null
  return `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/**
 * La librería entrega las fechas de Excel como Date a la medianoche UTC.
 * Se leen las partes en UTC para que no se corran un día según la zona
 * horaria del equipo. Si trae hora (p. ej. 23:59), se toma solo el día.
 */
function fechaDesdeDate(d: Date): string | null {
  if (Number.isNaN(d.getTime())) return null
  return isoValida(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

/** Número de serie de Excel (sistema 1900) → ISO. */
function fechaDesdeSerie(n: number): string | null {
  if (!Number.isFinite(n) || n < 1 || n > 120000) return null
  const ms = Math.round((Math.floor(n) - 25569) * 86400000)
  return fechaDesdeDate(new Date(ms))
}

/** Acepta Date, número de serie de Excel o texto d/m/aaaa (también con - o .). */
export function parsearFecha(c: Celda): string | null {
  if (c instanceof Date) return fechaDesdeDate(c)
  if (typeof c === 'number') return fechaDesdeSerie(c)
  if (typeof c === 'string') {
    const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\s*$/.exec(c)
    if (!m) return null
    let a = Number(m[3])
    if (m[3].length === 2) a += 2000
    return isoValida(a, Number(m[2]), Number(m[1]))
  }
  return null
}

// ---------- Números ----------

/**
 * Acepta números de Excel o texto en formato argentino ("1.234,56").
 * Texto con un solo punto y sin coma ("12.5") se toma como decimal,
 * salvo que tenga forma de miles ("1.234" o "1.234.567").
 */
export function parsearNumero(c: Celda): number | null {
  if (typeof c === 'number') return Number.isFinite(c) ? c : null
  if (typeof c !== 'string') return null
  // "$ 1.234,56", "-$ 5", "$-5", "US$ 3": se quita el signo de pesos o dólares.
  let s = c.trim().replace(/\s/g, '').replace(/^(-?)(US)?\$/i, '$1')
  if (s === '') return null
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.')
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '')
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

// ---------- Ratio ----------

const DIA_MS = 86400000

/**
 * Horas de una celda que read-excel-file convirtió en Date (duración u hora:
 * Google Sheets a veces guarda "700:1" como 700:01:00). Se invierte su
 * conversión de número de serie de Excel (parseExcelTimestamp):
 * ms = (serie − 1 − (serie ≥ 60 ? 1 : 0) − 25567) × día.
 */
export function horasDeDate(d: Date): number | null {
  const ms = d.getTime()
  if (Number.isNaN(ms)) return null
  let serie = ms / DIA_MS + 25568
  if (serie >= 59) serie += 1
  return serie * 24
}

/** Ratio: "700:1" → 700; duración u hora (Date) → sus horas; número solo. */
export function parsearRatio(c: Celda): number | null {
  if (c instanceof Date) {
    const h = horasDeDate(c)
    return h === null ? null : Math.floor(h + 1e-6)
  }
  if (typeof c === 'string') {
    const m = /^\s*([\d.,]+)\s*:\s*\d+([.,]\d+)?\s*(:\s*\d+\s*)?$/.exec(c)
    if (m) return parsearNumero(m[1])
  }
  return parsearNumero(c)
}

// ---------- Hojas y títulos ----------

export const TITULOS_MOV = ['Fecha', 'CCL', 'Ticker', 'Precio', 'Cantidad', 'Comision', 'Operación', 'Dividendo USD'] as const
export const TITULOS_CAT = ['Ticker', 'Name', 'Ratio', 'Industry', 'Location'] as const
const MIN_TITULOS = 3
/** La fila de títulos se busca entre las primeras filas de cada hoja. */
export const MAX_FILA_TITULOS = 10

interface HojaReconocida {
  nombre: string
  datos: Hoja
  /** Índice (desde 0) de la fila de títulos: fila real = filaTitulos + 1. */
  filaTitulos: number
  /** Índice de columna por título esperado. */
  cols: Map<string, number>
  /** Título tal como está en la planilla. */
  textos: Map<string, string>
  faltan: string[]
  /** Títulos esperados que aparecen más de una vez, con sus columnas. */
  repetidos: Map<string, number[]>
}

/**
 * Busca la fila de títulos entre las primeras MAX_FILA_TITULOS filas: la que
 * tiene más títulos reconocidos (si empatan, la de más arriba). Lo que haya
 * arriba se ignora.
 */
function reconocer(nombre: string, datos: Hoja, esperados: readonly string[]): HojaReconocida {
  let mejor: HojaReconocida | null = null
  for (let i = 0; i < Math.min(MAX_FILA_TITULOS, datos.length); i++) {
    const r = reconocerFila(nombre, datos, i, esperados)
    if (!mejor || r.cols.size > mejor.cols.size) mejor = r
  }
  return mejor ?? reconocerFila(nombre, datos, 0, esperados)
}

function reconocerFila(nombre: string, datos: Hoja, filaTitulos: number, esperados: readonly string[]): HojaReconocida {
  const presentes = new Map<string, [number, string]>()
  const todas = new Map<string, number[]>()
  ;(datos[filaTitulos] ?? []).forEach((c, i) => {
    if (vacia(c)) return
    const k = normalizar(String(c))
    if (!presentes.has(k)) presentes.set(k, [i, String(c).trim()])
    todas.set(k, [...(todas.get(k) ?? []), i])
  })
  const repetidos = new Map<string, number[]>()
  for (const t of esperados) {
    const cs = todas.get(normalizar(t))
    if (cs && cs.length > 1) repetidos.set(t, cs)
  }
  const cols = new Map<string, number>()
  const textos = new Map<string, string>()
  const faltan: string[] = []
  for (const t of esperados) {
    const p = presentes.get(normalizar(t))
    if (p) {
      cols.set(t, p[0])
      textos.set(t, p[1])
    } else faltan.push(t)
  }
  return { nombre, datos, filaTitulos, cols, textos, faltan, repetidos }
}

/** La hoja con más títulos de los esperados (al menos MIN_TITULOS). */
function elegirHoja(hojas: Map<string, Hoja>, esperados: readonly string[], excluir?: string): HojaReconocida | null {
  let mejor: HojaReconocida | null = null
  for (const [nombre, datos] of hojas) {
    if (nombre === excluir) continue
    const r = reconocer(nombre, datos, esperados)
    if (r.cols.size >= MIN_TITULOS && (!mejor || r.cols.size > mejor.cols.size)) mejor = r
  }
  return mejor
}

// ---------- Relleno ----------

const PARECE_TICKER = /^[A-Z][A-Z0-9.\-]{0,9}$/

/**
 * Hoja opcional con el título «Relleno» en una columna (en sus primeras
 * MAX_FILA_TITULOS filas): un ticker de EE.UU. por fila, desde la siguiente.
 * null si no hay hoja con ese título.
 */
function leerRelleno(hojas: Map<string, Hoja>, excluir: (string | undefined)[], errores: ErrorPlanilla[]): string[] | null {
  for (const [nombre, datos] of hojas) {
    if (excluir.includes(nombre)) continue
    for (let f = 0; f < Math.min(MAX_FILA_TITULOS, datos.length); f++) {
      const c = (datos[f] ?? []).findIndex((x) => !vacia(x) && normalizar(String(x)) === 'relleno')
      if (c < 0) continue
      const tickers: string[] = []
      datos.slice(f + 1).forEach((fila, i) => {
        if (vacia(fila[c])) return
        const t = celdaATexto(fila[c]).trim().toUpperCase()
        if (!PARECE_TICKER.test(t)) {
          errores.push({ hoja: nombre, fila: f + 2 + i, columna: `${letraColumna(c)} (${String(datos[f][c]).trim()})`, mensaje: `"${t}" no parece un ticker de EE.UU.; se ignora.` })
        } else if (!tickers.includes(t)) tickers.push(t)
      })
      return tickers
    }
  }
  return null
}

// ---------- Validación principal ----------

export function procesarPlanilla(hojas: Map<string, Hoja>): DatosPlanilla {
  const errores: ErrorPlanilla[] = []
  const lista = (t: readonly string[]) => t.join(', ')

  // Primero movimientos (más títulos propios); el catálogo, entre las demás.
  const hMov = elegirHoja(hojas, TITULOS_MOV)
  const hCat = elegirHoja(hojas, TITULOS_CAT, hMov?.nombre)
  const hojaMov = hMov?.nombre ?? 'Movimientos'
  const hojaCat = hCat?.nombre ?? 'Catálogo'

  const completa = (h: HojaReconocida | null, tipo: string, titulos: readonly string[], nombre: string): boolean => {
    if (!h) {
      errores.push({ hoja: nombre, fila: 0, columna: '', mensaje: `No se encontró la hoja de ${tipo}: ninguna hoja tiene, en sus primeras ${MAX_FILA_TITULOS} filas, los títulos ${lista(titulos)}.` })
      return false
    }
    if (h.repetidos.size) {
      const cuales = [...h.repetidos].map(([t, cs]) => `${t} (${cs.map(letraColumna).join(' y ')})`).join('; ')
      errores.push({ hoja: h.nombre, fila: h.filaTitulos + 1, columna: '', mensaje: `Columnas repetidas: ${cuales}. Dejá una sola de cada una; la hoja no se lee.` })
      return false
    }
    if (h.faltan.length) {
      errores.push({ hoja: h.nombre, fila: h.filaTitulos + 1, columna: '', mensaje: `Faltan columnas en la fila de títulos: ${lista(h.faltan)}.` })
      return false
    }
    return true
  }

  // --- Catálogo ---
  const catalogo: ItemCatalogo[] = []
  if (completa(hCat, 'catálogo', TITULOS_CAT, hojaCat)) {
    const h = hCat!
    type C = (typeof TITULOS_CAT)[number]
    const col = (n: C) => `${letraColumna(h.cols.get(n)!)} (${h.textos.get(n)})`
    const vistos = new Map<string, number>()
    h.datos.slice(h.filaTitulos + 1).forEach((fila, i) => {
      const nFila = h.filaTitulos + 2 + i // fila real de la planilla
      const v = (n: C) => fila[h.cols.get(n)!]
      if (TITULOS_CAT.every((n) => vacia(v(n)))) return
      const item: ItemCatalogo = {
        fila: nFila,
        ticker: null,
        empresa: celdaATexto(v('Name')).trim(),
        sector: celdaATexto(v('Industry')).trim(),
        pais: celdaATexto(v('Location')).trim(),
        ratio: null,
        conError: false,
      }
      const err = (n: C, mensaje: string) => {
        errores.push({ hoja: h.nombre, fila: nFila, columna: col(n), mensaje })
        item.conError = true
      }
      const t = celdaATexto(v('Ticker')).trim().toUpperCase()
      if (!t) err('Ticker', 'Ticker vacío.')
      else {
        item.ticker = t
        const previa = vistos.get(t)
        if (previa !== undefined) err('Ticker', `Ticker repetido: ${t} ya está en la fila ${previa}.`)
        else vistos.set(t, nFila)
      }
      const crudo = v('Ratio')
      const r = parsearRatio(crudo)
      if (vacia(crudo)) err('Ratio', 'Ratio vacío.')
      else if (r === null) err('Ratio', `Ratio no válido: "${celdaATexto(crudo)}" (usar, por ejemplo, 700:1).`)
      else if (r <= 0) err('Ratio', `Ratio debe ser mayor que 0 (vale ${r}).`)
      else item.ratio = r
      catalogo.push(item)
    })
  }
  const tickersCatalogo = new Set(catalogo.map((c) => c.ticker).filter((t): t is string => !!t))

  // --- Movimientos ---
  const movimientos: Movimiento[] = []
  const control: FilaControl[] = []
  if (completa(hMov, 'movimientos', TITULOS_MOV, hojaMov)) {
    const h = hMov!
    type C = (typeof TITULOS_MOV)[number]
    const col = (n: C) => `${letraColumna(h.cols.get(n)!)} (${h.textos.get(n)})`
    const ops: Record<string, Operacion> = { compra: 'Compra', venta: 'Venta', dividendo: 'Dividendo' }
    // Columna opcional «Ratio nuevo» (la escribe la exportación de la app): con ella
    // y la operación «Ratio», un split o cambio de ratio con 0 o menos CEDEARs.
    const iRatioNuevo = (h.datos[h.filaTitulos] ?? []).findIndex((c) => !vacia(c) && normalizar(String(c)) === 'ratio nuevo')
    h.datos.slice(h.filaTitulos + 1).forEach((fila, i) => {
      const nFila = h.filaTitulos + 2 + i // fila real de la planilla
      const v = (n: C) => fila[h.cols.get(n)!]
      const texto = (n: C) => celdaATexto(v(n))
      const opTexto = normalizar(texto('Operación'))
      const esRatio = opTexto === 'ratio'
      const operacion = esRatio ? 'Compra' : (ops[opTexto] ?? null)
      const tickerLeido = texto('Ticker').trim().toUpperCase()
      const cantLeida = vacia(v('Cantidad')) ? null : parsearNumero(v('Cantidad'))
      const controlar = (estado: FilaControl['estado'], motivo: string) => {
        const ult = control.at(-1)
        // Filas vacías seguidas (arrastradas): un solo rango.
        if (estado === 'ignorada' && ult?.estado === 'ignorada' && ult.hasta === nFila - 1) ult.hasta = nFila
        else control.push({ fila: nFila, hasta: nFila, ticker: tickerLeido, cantidad: operacion === 'Dividendo' ? null : cantLeida, estado, motivo })
      }
      // Filas arrastradas ("Compra" y fórmulas hasta abajo): se ignoran.
      if (vacia(v('Ticker')) && vacia(v('Cantidad'))) return controlar('ignorada', 'sin Ticker ni Cantidad')
      if (vacia(v('Ticker'))) return controlar('descartada', 'sin Ticker')
      if (operacion === 'Dividendo' && vacia(v('Dividendo USD'))) return controlar('descartada', 'Dividendo sin Dividendo USD')
      if (operacion !== 'Dividendo' && vacia(v('Cantidad'))) return controlar('descartada', 'sin Cantidad')
      const columnasConError: string[] = []

      const m: Movimiento = {
        fila: nFila, fecha: null, operacion, ticker: null, cantidad: null, precio: null,
        montoARS: null, comisionARS: null, ccl: null, montoUSD: null, conError: false,
      }
      const err = (n: C, mensaje: string) => {
        errores.push({ hoja: h.nombre, fila: nFila, columna: col(n), mensaje })
        m.conError = true
        if (!columnasConError.includes(h.textos.get(n)!)) columnasConError.push(h.textos.get(n)!)
      }
      const num = (n: C, minimo: 'mayor' | 'cero', obligatorio = true): number | null => {
        if (vacia(v(n))) {
          if (obligatorio) err(n, 'Obligatorio.')
          return null
        }
        const x = parsearNumero(v(n))
        if (x === null) err(n, `No es un número: "${texto(n)}".`)
        else if (minimo === 'mayor' && x <= 0) err(n, `Debe ser mayor que 0 (vale ${x}).`)
        else if (minimo === 'cero' && x < 0) err(n, `No puede ser negativo (vale ${x}).`)
        else return x
        return null
      }

      if (vacia(v('Fecha'))) err('Fecha', 'Obligatoria.')
      else {
        m.fecha = parsearFecha(v('Fecha'))
        if (!m.fecha) err('Fecha', `Fecha inválida: "${texto('Fecha')}" (usar día/mes/año).`)
      }
      const t = texto('Ticker').trim().toUpperCase()
      m.ticker = t
      if (hCat && !tickersCatalogo.has(t)) err('Ticker', `${t} no está en el Catálogo.`)

      if (!opTexto) err('Operación', 'Obligatoria (Compra, Venta o Dividendo).')
      else if (!operacion) err('Operación', `"${texto('Operación')}" no es Compra, Venta ni Dividendo.`)
      else if (esRatio) {
        // Split o cambio de ratio: CEDEARs recibidos (entero, también 0 o negativo), sin precio.
        m.ratio = true
        const q = parsearNumero(v('Cantidad'))
        if (q === null || !Number.isInteger(q)) err('Cantidad', `Tiene que ser un número entero (vale "${texto('Cantidad')}").`)
        else m.cantidad = q
        m.precio = 0
        m.montoARS = 0
        m.comisionARS = num('Comision', 'cero', false) ?? (vacia(v('Comision')) ? 0 : null)
        const c = parsearNumero(v('CCL'))
        m.ccl = c !== null && c > 0 ? c : null
        const r = iRatioNuevo >= 0 && !vacia(fila[iRatioNuevo]) ? parsearNumero(fila[iRatioNuevo]) : null
        m.ratioNuevo = r !== null && r > 0 ? r : null
      } else if (operacion === 'Dividendo') {
        // Los dividendos se cobran siempre en dólares.
        m.montoUSD = num('Dividendo USD', 'mayor')
      } else {
        m.cantidad = num('Cantidad', 'mayor')
        m.precio = num('Precio', operacion === 'Venta' ? 'mayor' : 'cero')
        m.comisionARS = num('Comision', 'cero', false) ?? (vacia(v('Comision')) ? 0 : null)
        // Compra con Precio 0 = cambio de ratio: el CCL solo hace falta para
        // pasar a dólares una comisión, si la hay.
        if (operacion === 'Compra' && m.precio === 0 && !m.comisionARS) {
          const c = parsearNumero(v('CCL'))
          m.ccl = c !== null && c > 0 ? c : null
        } else m.ccl = num('CCL', 'mayor')
        if (m.precio !== null && m.cantidad !== null) m.montoARS = m.precio * m.cantidad
      }
      movimientos.push(m)
      controlar(m.conError ? 'descartada' : 'usada', m.conError ? `error en ${columnasConError.join(', ')}` : '')
    })
  }

  errores.sort((a, b) => (a.hoja === b.hoja ? a.fila - b.fila : a.hoja === hojaMov ? -1 : 1))
  // --- Relleno (hoja opcional) ---
  const relleno = leerRelleno(hojas, [hMov?.nombre, hCat?.nombre], errores)

  return { movimientos, catalogo, errores, control, relleno }
}
