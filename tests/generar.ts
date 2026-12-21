// Planillas de prueba (datos inventados) armadas sobre la de Google Sheets.
// planillaGrande: la hoja de movimientos queda de ~1 MB sin comprimir, así
// fflate supera su umbral de 512 KB (donde antes usaba un Web Worker).
import { readFileSync } from 'node:fs'
import { strToU8, unzipSync, zipSync } from 'fflate'

export function planillaGrande(filasDeDatos = 6000): Uint8Array {
  const mov: Valor[][] = [TITULOS_MOV]
  for (let i = 2; i <= filasDeDatos + 1; i++) {
    mov.push([`${String((i % 28) + 1).padStart(2, '0')}/01/2026`, 1000 + (i % 400), 'AAPL', 3.5, i, { f: `D${i}*E${i}*0.005`, v: 3.5 * i * 0.005 }, 'Compra', ''])
  }
  return planillaDe(mov, [
    TITULOS_CAT,
    ['AAPL', 'Apple', { horas: 20 + 1 / 60 }, 'Tecnología', 'Estados Unidos'],
    ['KO', 'Coca-Cola', '5:1', 'Consumo', 'Estados Unidos'],
    ['MSFT', 'Microsoft', '30:1', 'Tecnología', 'Estados Unidos'],
    ['VIST', 'Vista', 3, 'Energía', 'México'],
    ['MELI', 'MercadoLibre', { horas: 120 + 1 / 60 }, 'Comercio', 'Argentina'],
  ])
}

/**
 * Celda de prueba: texto, número, fórmula con su valor calculado, fecha real
 * (formato dd/mm/yyyy) o duración (formato [h]:mm:ss, como guarda Google
 * Sheets un "700:1").
 */
export type Valor = string | number | null | undefined | { f: string; v: number } | { fecha: string } | { horas: number }
const xml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const ESTILO_FECHA = 2 // xf con dd/mm/yyyy en la planilla base
const ESTILO_DURACION = 4 // xf que se agrega con [h]:mm:ss
const serie = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5 + 25569

function celda(ref: string, v: Valor): string {
  if (v === null || v === undefined || v === '') return ''
  if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`
  if (typeof v === 'string') return `<c r="${ref}" t="inlineStr"><is><t>${xml(v)}</t></is></c>`
  if ('f' in v) return `<c r="${ref}"><f>${xml(v.f)}</f><v>${v.v}</v></c>`
  if ('fecha' in v) return `<c r="${ref}" s="${ESTILO_FECHA}"><v>${serie(v.fecha)}</v></c>`
  return `<c r="${ref}" s="${ESTILO_DURACION}"><v>${v.horas / 24}</v></c>`
}

function hojaXML(original: string, filas: Valor[][]): string {
  const col = (i: number) => String.fromCharCode(65 + i)
  // Una fila sin celdas no se escribe (como hacen Excel y Google Sheets).
  const datos = filas
    .map((f, r) => {
      const celdas = f.map((v, i) => celda(`${col(i)}${r + 1}`, v)).join('')
      return celdas ? `<row r="${r + 1}">${celdas}</row>` : ''
    })
    .join('')
  return original.replace(/<sheetData>[\s\S]*<\/sheetData>/, `<sheetData>${datos}</sheetData>`).replace(/<dimension[^>]*\/>/, '')
}

/** Planilla con las filas dadas (la primera de cada hoja es la de títulos). */
export function planillaDe(hoja1: Valor[][], hoja2: Valor[][], nombres: [string, string] = ['Hoja 1', 'Tickers']): Uint8Array {
  const archivos = unzipSync(new Uint8Array(readFileSync('ejemplo/google-sheets-android.xlsx')))
  const d = new TextDecoder()
  archivos['xl/worksheets/sheet1.xml'] = strToU8(hojaXML(d.decode(archivos['xl/worksheets/sheet1.xml']), hoja1))
  archivos['xl/worksheets/sheet2.xml'] = strToU8(hojaXML(d.decode(archivos['xl/worksheets/sheet2.xml']), hoja2))
  const libro = d.decode(archivos['xl/workbook.xml']).replace('name="Movimientos"', `name="${xml(nombres[0])}"`).replace('name="Catálogo"', `name="${xml(nombres[1])}"`)
  archivos['xl/workbook.xml'] = strToU8(libro)
  const estilos = d
    .decode(archivos['xl/styles.xml'])
    .replace('<numFmts count="1">', '<numFmts count="2">')
    .replace('</numFmts>', '<numFmt numFmtId="165" formatCode="[h]:mm:ss"/></numFmts>')
    .replace('<cellXfs count="4">', '<cellXfs count="5">')
    .replace('</cellXfs>', '<xf borderId="0" fillId="0" fontId="0" numFmtId="165" xfId="0" applyNumberFormat="1"/></cellXfs>')
  archivos['xl/styles.xml'] = strToU8(estilos)
  return zipSync(archivos, { level: 6 })
}

export const TITULOS_MOV = ['Fecha', 'CCL', 'Ticker', 'Precio', 'Cantidad', 'Comision', 'Operación', 'Dividendo USD']
export const TITULOS_CAT = ['Ticker', 'Name', 'Ratio', 'Industry', 'Location']
