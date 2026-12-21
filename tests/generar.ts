// Genera un .xlsx grande (datos inventados) a partir de la planilla de
// Google Sheets: la hoja Movimientos queda de ~1 MB sin comprimir, así
// fflate supera su umbral de 512 KB (donde antes usaba un Web Worker).
import { readFileSync } from 'node:fs'
import { strToU8, unzipSync, zipSync } from 'fflate'

export function planillaGrande(filasDeDatos = 6000): Uint8Array {
  const archivos = unzipSync(new Uint8Array(readFileSync('ejemplo/google-sheets-android.xlsx')))
  const hojaOriginal = new TextDecoder().decode(archivos['xl/worksheets/sheet1.xml'])
  const filas: string[] = []
  for (let i = 2; i <= filasDeDatos + 1; i++) {
    filas.push(
      `<row r="${i}"><c r="A${i}" t="inlineStr"><is><t>${String((i % 28) + 1).padStart(2, '0')}/01/2026</t></is></c>` +
        `<c r="B${i}" t="inlineStr"><is><t>Compra</t></is></c><c r="C${i}" t="inlineStr"><is><t>AAPL</t></is></c>` +
        `<c r="D${i}"><v>${i}</v></c><c r="E${i}"><v>${i * 3.5}</v></c><c r="F${i}"><v>${i % 7}</v></c>` +
        `<c r="G${i}"><v>${1000 + (i % 400)}</v></c><c r="H${i}" t="inlineStr"><is><t>ARS</t></is></c></row>`,
    )
  }
  const fila1 = hojaOriginal.match(/<row r="1"[\s\S]*?<\/row>/)![0]
  const hoja = hojaOriginal
    .replace(/<sheetData>[\s\S]*<\/sheetData>/, `<sheetData>${fila1}${filas.join('')}</sheetData>`)
    .replace(/<dimension[^>]*\/>/, '')
  archivos['xl/worksheets/sheet1.xml'] = strToU8(hoja)
  return zipSync(archivos, { level: 6 })
}

type Valor = string | number | null | undefined
const xml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function hojaXML(original: string, filas: Valor[][]): string {
  const col = (i: number) => String.fromCharCode(65 + i)
  const datos = filas
    .map((f, r) => {
      const celdas = f
        .map((v, i) => {
          if (v === null || v === undefined || v === '') return ''
          const ref = `${col(i)}${r + 1}`
          return typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${xml(v)}</t></is></c>`
        })
        .join('')
      return `<row r="${r + 1}">${celdas}</row>`
    })
    .join('')
  return original.replace(/<sheetData>[\s\S]*<\/sheetData>/, `<sheetData>${datos}</sheetData>`).replace(/<dimension[^>]*\/>/, '')
}

/** Planilla con las filas dadas (la primera de cada hoja es el encabezado). */
export function planillaDe(movimientos: Valor[][], catalogo: Valor[][]): Uint8Array {
  const archivos = unzipSync(new Uint8Array(readFileSync('ejemplo/google-sheets-android.xlsx')))
  const d = new TextDecoder()
  archivos['xl/worksheets/sheet1.xml'] = strToU8(hojaXML(d.decode(archivos['xl/worksheets/sheet1.xml']), movimientos))
  archivos['xl/worksheets/sheet2.xml'] = strToU8(hojaXML(d.decode(archivos['xl/worksheets/sheet2.xml']), catalogo))
  return zipSync(archivos, { level: 6 })
}
