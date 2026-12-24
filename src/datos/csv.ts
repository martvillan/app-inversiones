// Formato de los archivos de la app (docs/especificacion.md, «Archivos de la
// app»). Pensado para abrirse en Excel o Hojas de cálculo en español
// (Argentina): UTF-8 con BOM, separador «;», coma decimal sin separador de
// miles, fechas dd/mm/aaaa y fin de línea CRLF. Al final, una línea de
// control «fin;<cantidad de filas>». Funciones puras (sin DOM).

export const BOM = '\uFEFF'
export const FIN = 'fin'

// ---------- escribir ----------

/** Entre comillas si tiene «;», comillas, saltos de línea o espacios en los extremos (la coma decimal, no). */
function campo(s: string): string {
  return /[;"\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * Archivo completo: encabezado, filas y la línea de control con la cantidad
 * de filas de datos.
 */
export function escribirCSV(encabezado: readonly string[], filas: readonly (readonly string[])[]): string {
  const lineas = [encabezado, ...filas, [FIN, String(filas.length)]].map((f) => f.map(campo).join(';'))
  return BOM + lineas.join('\r\n') + '\r\n'
}

/**
 * Número con coma decimal y sin separador de miles, con todos los dígitos
 * necesarios para volver exactamente al mismo número al leerlo.
 */
export function numeroCSV(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return ''
  return sinExponente(String(n)).replace('.', ',')
}

/** «1.5e-7» → «0.00000015»; «1e21» → «1000000000000000000000». */
function sinExponente(s: string): string {
  const m = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(s)
  if (!m) return s
  const [, signo, ent, dec = '', expTxt] = m
  const exp = Number(expTxt)
  const digitos = ent + dec
  const punto = 1 + exp // posición del punto contando desde el primer dígito
  if (punto <= 0) return `${signo}0.${'0'.repeat(-punto)}${digitos}`
  if (punto >= digitos.length) return signo + digitos + '0'.repeat(punto - digitos.length)
  return `${signo}${digitos.slice(0, punto)}.${digitos.slice(punto)}`
}

/** ISO aaaa-mm-dd → dd/mm/aaaa. */
export function fechaCSV(iso: string | null): string {
  if (!iso) return ''
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

// ---------- leer ----------

export type ProblemaControl =
  | { tipo: 'falta' }
  | { tipo: 'cantidad'; dice: number; hay: number }
  | { tipo: 'restos'; lineas: number }

export interface CSVLeido {
  encabezado: string[]
  /** Filas de datos (sin las vacías), con su número de línea (1 = encabezado). */
  filas: { linea: number; campos: string[] }[]
  /** Problemas con la línea de control (vacío = bien). */
  problemas: ProblemaControl[]
}

/** Texto de un problema, para el aviso. */
export function textoProblema(p: ProblemaControl): string {
  if (p.tipo === 'falta') return 'falta la línea de control del final («fin;…»): el archivo puede estar cortado'
  if (p.tipo === 'cantidad') return `la línea de control dice ${p.dice} ${p.dice === 1 ? 'fila' : 'filas'} y hay ${p.hay}`
  return `hay ${p.lineas} ${p.lineas === 1 ? 'línea' : 'líneas'} después de la línea de control (restos de una versión anterior, por ejemplo): se ignoran`
}

/** Separa en filas y campos, respetando comillas. */
function partir(texto: string, sep: string): { linea: number; campos: string[] }[] {
  const filas: { linea: number; campos: string[] }[] = []
  let campos: string[] = []
  let actual = ''
  let comillas = false
  let linea = 1
  let inicio = 1
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (comillas) {
      if (c === '"') {
        if (texto[i + 1] === '"') {
          actual += '"'
          i++
        } else comillas = false
      } else {
        if (c === '\n') linea++
        actual += c
      }
    } else if (c === '"' && actual === '') comillas = true
    else if (c === sep) {
      campos.push(actual)
      actual = ''
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && texto[i + 1] === '\n') i++
      campos.push(actual)
      filas.push({ linea: inicio, campos })
      campos = []
      actual = ''
      linea++
      inicio = linea
    } else actual += c
  }
  if (actual !== '' || campos.length) {
    campos.push(actual)
    filas.push({ linea: inicio, campos })
  }
  return filas
}

const vaciaFila = (campos: string[]) => campos.every((c) => c.trim() === '')

/**
 * Lee un archivo de la app, tolerante: con o sin BOM, «;» o «,» como
 * separador (el que tenga el encabezado), con o sin línea de control. Lo que
 * esté después de la línea de control se ignora y se informa.
 */
export function leerCSV(texto: string): CSVLeido {
  const t = texto.startsWith(BOM) ? texto.slice(1) : texto
  const primera = t.split(/\r?\n/, 1)[0] ?? ''
  const sep = (primera.match(/;/g)?.length ?? 0) >= (primera.match(/,/g)?.length ?? 0) ? ';' : ','
  const todas = partir(t, sep)
  const encabezado = (todas.shift()?.campos ?? []).map((c) => c.trim())
  const filas: CSVLeido['filas'] = []
  const problemas: ProblemaControl[] = []
  let i = 0
  let control: number | null | undefined
  for (; i < todas.length; i++) {
    const f = todas[i]
    if (vaciaFila(f.campos)) continue
    if (f.campos[0].trim().toLowerCase() === FIN) {
      const n = Number(f.campos[1]?.trim())
      control = Number.isInteger(n) && n >= 0 ? n : null
      i++
      break
    }
    filas.push(f)
  }
  if (control === undefined) problemas.push({ tipo: 'falta' })
  else {
    if (control === null || control !== filas.length) problemas.push({ tipo: 'cantidad', dice: control ?? NaN, hay: filas.length })
    const restos = todas.slice(i).filter((f) => !vaciaFila(f.campos)).length
    if (restos) problemas.push({ tipo: 'restos', lineas: restos })
  }
  return { encabezado, filas, problemas }
}

/**
 * Número de un campo: coma o punto decimal. Con los dos, el último que
 * aparece es el decimal y el otro, separador de miles («1.234,5» o
 * «1,234.5»). Vacío → null; texto que no es número → NaN.
 */
export function leerNumero(s: string): number | null {
  let x = s.trim().replace(/\s/g, '')
  if (x === '') return null
  const coma = x.lastIndexOf(',')
  const punto = x.lastIndexOf('.')
  if (coma >= 0 && punto >= 0) x = coma > punto ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, '')
  else if (coma >= 0) x = x.replace(',', '.')
  if (!/^-?\d+(\.\d+)?$/.test(x)) return NaN
  return Number(x)
}

/** dd/mm/aaaa (también d/m/aaaa) o aaaa-mm-dd → ISO; null si no es válida. */
export function leerFecha(s: string): string | null {
  const x = s.trim()
  let a: number, m: number, d: number
  let r = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(x)
  if (r) [d, m, a] = [Number(r[1]), Number(r[2]), Number(r[3])]
  else if ((r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(x))) [a, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])]
  else return null
  if (a < 1900 || a > 2200 || m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(a, m, 0)).getUTCDate()) return null
  return `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/**
 * Bytes → texto: UTF-8 (con o sin BOM); si no es UTF-8 válido (un CSV
 * guardado por Excel como «CSV delimitado por comas»), Windows-1252.
 */
export function decodificar(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}
