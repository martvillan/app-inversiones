// Exportar a Excel (especificación 3.8): un .xlsx nuevo con las hojas
// Movimientos, Catálogo y Relleno, en el formato que reconoce «Importar
// desde Excel». Se arma en memoria (sin librerías) y se descarga: no
// modifica ningún archivo.
import { TITULOS_CAT, TITULOS_MOV } from '../planilla'
import { armarZipSinCompresion } from '../zip'
import type { LecturaTablas, MovApp } from './tablas'

/** Columna opcional que la importación reconoce: el ratio nuevo de un «Ratio» (split o cambio de ratio). */
export const TITULO_RATIO_NUEVO = 'Ratio nuevo'

type Celda = string | number | null | { fecha: string }

const xml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** Número de serie de Excel de una fecha ISO. */
const serie = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5 + 25569
const ESTILO_FECHA = 1
const ESTILO_TITULO = 2

function columna(i: number): string {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

function celda(ref: string, v: Celda, titulo: boolean): string {
  if (v === null || v === '') return ''
  if (typeof v === 'number') return Number.isFinite(v) ? `<c r="${ref}"><v>${v}</v></c>` : ''
  if (typeof v === 'string') return `<c r="${ref}" t="inlineStr"${titulo ? ` s="${ESTILO_TITULO}"` : ''}><is><t xml:space="preserve">${xml(v)}</t></is></c>`
  return `<c r="${ref}" s="${ESTILO_FECHA}"><v>${serie(v.fecha)}</v></c>`
}

function hoja(filas: Celda[][]): string {
  const datos = filas.map((f, r) => `<row r="${r + 1}">${f.map((v, i) => celda(`${columna(i)}${r + 1}`, v, r === 0)).join('')}</row>`).join('')
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<sheetData>${datos}</sheetData></worksheet>`
  )
}

/** Fila de la hoja Movimientos (títulos de la planilla, más «Ratio nuevo»). */
function filaMovimiento(m: MovApp): Celda[] {
  // Fecha, CCL, Ticker, Precio, Cantidad, Comision, Operación, Dividendo USD, Ratio nuevo
  const fecha = { fecha: m.fecha }
  if (m.operacion === 'Dividendo') return [fecha, null, m.ticker, null, null, null, 'Dividendo', m.dividendo, null]
  if (m.operacion === 'Ratio') return [fecha, m.ccl, m.ticker, 0, m.cantidad, m.comision, 'Ratio', null, m.ratioNuevo]
  return [fecha, m.ccl, m.ticker, m.precio, m.cantidad, m.comision ?? 0, m.operacion, null, null]
}

export interface Exportacion {
  bytes: Uint8Array
  movimientos: number
  papeles: number
  relleno: number
  /** Filas de movimientos con errores: no se exportan. */
  conError: number
}

/** Arma el .xlsx con lo leído de la carpeta. Las filas de movimientos con errores no se exportan. */
export function exportarXlsx(l: LecturaTablas): Exportacion {
  const movs = l.tablas.movimientos.filter((_, i) => !l.datos.movimientos[i]?.conError)
  const hojaMov = hoja([[...TITULOS_MOV, TITULO_RATIO_NUEVO], ...movs.map(filaMovimiento)])
  // Ticker, Name, Ratio, Industry, Location (el país, como está: en inglés).
  const hojaCat = hoja([[...TITULOS_CAT], ...l.tablas.catalogo.map((p) => [p.ticker, p.empresa, p.ratio, p.sector, p.pais])])
  const hojaRelleno = hoja([['Relleno'], ...l.tablas.relleno.map((t) => [t])])
  const hojas = ['Movimientos', 'Catálogo', 'Relleno']
  const enc = new TextEncoder()
  const archivo = (nombre: string, texto: string) => ({ nombre, datos: enc.encode(texto) })
  const tipo = 'application/vnd.openxmlformats-officedocument'
  const bytes = armarZipSinCompresion([
    archivo(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="${tipo}.spreadsheetml.sheet.main+xml"/>` +
        hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipo}.spreadsheetml.worksheet+xml"/>`).join('') +
        `<Override PartName="/xl/styles.xml" ContentType="${tipo}.spreadsheetml.styles+xml"/></Types>`,
    ),
    archivo(
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ),
    archivo(
      'xl/workbook.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        hojas.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
        '</sheets></workbook>',
    ),
    archivo(
      'xl/_rels/workbook.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    archivo(
      'xl/styles.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>' +
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    ),
    archivo('xl/worksheets/sheet1.xml', hojaMov),
    archivo('xl/worksheets/sheet2.xml', hojaCat),
    archivo('xl/worksheets/sheet3.xml', hojaRelleno),
  ])
  return { bytes, movimientos: movs.length, papeles: l.tablas.catalogo.length, relleno: l.tablas.relleno.length, conError: l.tablas.movimientos.length - movs.length }
}

/** Nombre del archivo descargado: inversiones-aaaa-mm-dd.xlsx. */
export const nombreExportacion = (hoy: string) => `inversiones-${hoy}.xlsx`
