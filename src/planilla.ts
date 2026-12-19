// Lectura y validación de la planilla. Funciones puras (sin DOM) para
// poder probarlas con Vitest.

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
  montoARS: number | null
  comisionARS: number | null
  ccl: number | null
  moneda: 'ARS' | 'USD' | null
  montoUSD: number | null
  /** Texto original de cada celda, para mostrar "tal como se leyó". */
  crudo: string[]
  conError: boolean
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

export interface DatosPlanilla {
  movimientos: Movimiento[]
  catalogo: ItemCatalogo[]
  errores: ErrorPlanilla[]
}

export const HOJA_MOV = 'Movimientos'
export const HOJA_CAT = 'Catálogo'

export const COLS_MOV = [
  'Fecha',
  'Operación',
  'Ticker',
  'Cantidad',
  'Monto ARS',
  'Comisión ARS',
  'CCL',
  'Moneda',
  'Monto USD',
] as const

export const COLS_CAT = ['Ticker', 'Empresa', 'Sector', 'País', 'Ratio'] as const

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
  let s = c.trim().replace(/\s/g, '').replace(/^\$/, '').replace(/^US\$/i, '')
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

// ---------- Encabezados ----------

/** Devuelve índice de columna por nombre esperado, o errores si faltan. */
function mapearEncabezados(
  hoja: string,
  filaEnc: Celda[] | undefined,
  esperadas: readonly string[],
  errores: ErrorPlanilla[],
): Map<string, number> | null {
  const mapa = new Map<string, number>()
  const presentes = new Map<string, number>()
  ;(filaEnc ?? []).forEach((c, i) => {
    if (!vacia(c)) {
      const k = normalizar(String(c))
      if (!presentes.has(k)) presentes.set(k, i)
    }
  })
  const faltan: string[] = []
  for (const col of esperadas) {
    const i = presentes.get(normalizar(col))
    if (i === undefined) faltan.push(col)
    else mapa.set(col, i)
  }
  if (faltan.length) {
    errores.push({
      hoja,
      fila: 1,
      columna: '',
      mensaje: `Faltan columnas en la fila de encabezados: ${faltan.join(', ')}.`,
    })
    return null
  }
  return mapa
}

// ---------- Validación principal ----------

export function procesarPlanilla(hojas: Map<string, Hoja>): DatosPlanilla {
  const errores: ErrorPlanilla[] = []

  const buscarHoja = (nombre: string): Hoja | undefined => {
    for (const [n, datos] of hojas) if (normalizar(n) === normalizar(nombre)) return datos
    return undefined
  }

  // --- Catálogo ---
  const catalogo: ItemCatalogo[] = []
  const hojaCat = buscarHoja(HOJA_CAT)
  if (!hojaCat) {
    errores.push({ hoja: HOJA_CAT, fila: 0, columna: '', mensaje: `No existe la hoja "${HOJA_CAT}".` })
  } else {
    const cols = mapearEncabezados(HOJA_CAT, hojaCat[0], COLS_CAT, errores)
    if (cols) {
      const col = (n: (typeof COLS_CAT)[number]) => `${letraColumna(cols.get(n)!)} (${n})`
      const vistos = new Map<string, number>()
      hojaCat.slice(1).forEach((fila, i) => {
        const nFila = i + 2
        const v = (n: (typeof COLS_CAT)[number]) => fila[cols.get(n)!]
        if (COLS_CAT.every((n) => vacia(v(n)))) return
        const err = (columna: string, mensaje: string) => {
          errores.push({ hoja: HOJA_CAT, fila: nFila, columna, mensaje })
          item.conError = true
        }
        const item: ItemCatalogo = {
          fila: nFila,
          ticker: null,
          empresa: celdaATexto(v('Empresa')),
          sector: celdaATexto(v('Sector')),
          pais: celdaATexto(v('País')),
          ratio: null,
          conError: false,
        }
        const t = celdaATexto(v('Ticker')).trim().toUpperCase()
        if (!t) err(col('Ticker'), 'Ticker vacío.')
        else {
          item.ticker = t
          const previa = vistos.get(t)
          if (previa !== undefined) err(col('Ticker'), `Ticker repetido: ${t} ya está en la fila ${previa}.`)
          else vistos.set(t, nFila)
        }
        const r = parsearNumero(v('Ratio'))
        if (vacia(v('Ratio'))) err(col('Ratio'), 'Ratio vacío.')
        else if (r === null) err(col('Ratio'), `Ratio no es un número: "${celdaATexto(v('Ratio'))}".`)
        else if (r <= 0) err(col('Ratio'), `Ratio debe ser mayor que 0 (vale ${r}).`)
        else item.ratio = r
        catalogo.push(item)
      })
    }
  }
  const tickersCatalogo = new Set(catalogo.map((c) => c.ticker).filter((t): t is string => !!t))

  // --- Movimientos ---
  const movimientos: Movimiento[] = []
  const hojaMov = buscarHoja(HOJA_MOV)
  if (!hojaMov) {
    errores.push({ hoja: HOJA_MOV, fila: 0, columna: '', mensaje: `No existe la hoja "${HOJA_MOV}".` })
  } else {
    const cols = mapearEncabezados(HOJA_MOV, hojaMov[0], COLS_MOV, errores)
    if (cols) {
      type C = (typeof COLS_MOV)[number]
      const col = (n: C) => `${letraColumna(cols.get(n)!)} (${n})`
      hojaMov.slice(1).forEach((fila, i) => {
        const nFila = i + 2
        const v = (n: C) => fila[cols.get(n)!]
        if (COLS_MOV.every((n) => vacia(v(n)))) return
        const m: Movimiento = {
          fila: nFila,
          fecha: null,
          operacion: null,
          ticker: null,
          cantidad: null,
          montoARS: null,
          comisionARS: null,
          ccl: null,
          moneda: null,
          montoUSD: null,
          crudo: COLS_MOV.map((n) => celdaATexto(v(n))),
          conError: false,
        }
        const err = (c: C, mensaje: string) => {
          errores.push({ hoja: HOJA_MOV, fila: nFila, columna: col(c), mensaje })
          m.conError = true
        }
        const texto = (c: C) => celdaATexto(v(c))

        /** Número opcional: si está, tiene que ser número. */
        const numOpc = (c: C): number | null => {
          if (vacia(v(c))) return null
          const n = parsearNumero(v(c))
          if (n === null) err(c, `No es un número: "${texto(c)}".`)
          return n
        }
        const numMayorCero = (c: C): number | null => {
          if (vacia(v(c))) {
            err(c, 'Obligatorio.')
            return null
          }
          const n = numOpc(c)
          if (n !== null && n <= 0) {
            err(c, `Debe ser mayor que 0 (vale ${n}).`)
            return null
          }
          return n
        }
        const numCeroOMas = (c: C): number | null => {
          if (vacia(v(c))) {
            err(c, 'Obligatorio (si no corresponde, cargar 0).')
            return null
          }
          const n = numOpc(c)
          if (n !== null && n < 0) {
            err(c, `No puede ser negativo (vale ${n}).`)
            return null
          }
          return n
        }

        // Fecha
        if (vacia(v('Fecha'))) err('Fecha', 'Obligatoria.')
        else {
          m.fecha = parsearFecha(v('Fecha'))
          if (!m.fecha) err('Fecha', `Fecha inválida: "${texto('Fecha')}" (usar día/mes/año).`)
        }

        // Ticker
        const t = texto('Ticker').trim().toUpperCase()
        if (!t) err('Ticker', 'Obligatorio.')
        else {
          m.ticker = t
          if (hojaCat && !tickersCatalogo.has(t)) err('Ticker', `${t} no está en el Catálogo.`)
        }

        // Operación
        const op = normalizar(texto('Operación'))
        const ops: Record<string, Operacion> = { compra: 'Compra', venta: 'Venta', dividendo: 'Dividendo' }
        m.operacion = ops[op] ?? null
        if (!op) err('Operación', 'Obligatoria (Compra, Venta o Dividendo).')
        else if (!m.operacion) err('Operación', `"${texto('Operación')}" no es Compra, Venta ni Dividendo.`)

        // Moneda (si está, tiene que ser ARS o USD)
        const mon = texto('Moneda').trim().toUpperCase()
        if (mon === 'ARS' || mon === 'USD') m.moneda = mon
        else if (mon) err('Moneda', `"${texto('Moneda')}" no es ARS ni USD.`)

        if (m.operacion === 'Compra' || m.operacion === 'Venta') {
          m.cantidad = numMayorCero('Cantidad')
          m.ccl = numMayorCero('CCL')
          m.montoARS = numCeroOMas('Monto ARS')
          m.comisionARS = numCeroOMas('Comisión ARS')
          m.montoUSD = numOpc('Monto USD')
        } else if (m.operacion === 'Dividendo') {
          m.cantidad = numOpc('Cantidad')
          m.ccl = numOpc('CCL')
          m.comisionARS = numOpc('Comisión ARS')
          if (!mon) err('Moneda', 'Obligatoria en un Dividendo (ARS o USD).')
          if (m.moneda === 'ARS') {
            m.montoARS = numMayorCero('Monto ARS')
            m.montoUSD = numOpc('Monto USD')
          } else if (m.moneda === 'USD') {
            m.montoUSD = numMayorCero('Monto USD')
            m.montoARS = numOpc('Monto ARS')
          } else {
            m.montoARS = numOpc('Monto ARS')
            m.montoUSD = numOpc('Monto USD')
          }
        } else {
          m.cantidad = numOpc('Cantidad')
          m.ccl = numOpc('CCL')
          m.montoARS = numOpc('Monto ARS')
          m.comisionARS = numOpc('Comisión ARS')
          m.montoUSD = numOpc('Monto USD')
        }
        movimientos.push(m)
      })
    }
  }

  errores.sort((a, b) => (a.hoja === b.hoja ? a.fila - b.fila : a.hoja === HOJA_MOV ? -1 : 1))
  return { movimientos, catalogo, errores }
}
