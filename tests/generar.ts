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
