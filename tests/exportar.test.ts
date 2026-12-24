// Exportar a Excel: exportar e importar da los mismos datos (ida y vuelta).
// Datos inventados.
import { describe, expect, it } from 'vitest'
import { escribirCSV } from '../src/datos/csv'
import { exportarXlsx, nombreExportacion } from '../src/datos/exportar'
import { COLUMNAS, importarPlanilla, leerTablas, type MovApp } from '../src/datos/tablas'
import { procesarPlanilla } from '../src/planilla'
import { leerHojas } from '../src/xlsx'

const MOV = [
  ['m0001', '10/01/2024', 'Compra', 'KO', '10', '20000,5', '160,25', '1200,75', '', ''],
  ['m0002', '15/02/2024', 'Compra', 'MSFT', '4', '30000', '240', '1250', '', ''],
  ['m0003', '01/03/2024', 'Venta', 'KO', '4', '22000', '140,8', '1300', '', ''],
  ['m0004', '20/03/2024', 'Dividendo', 'KO', '', '', '', '', '1,57', ''],
  ['m0005', '10/04/2024', 'Ratio', 'MSFT', '4', '', '', '', '', '60'], // con CEDEARs
  ['m0006', '10/05/2024', 'Ratio', 'KO', '0', '', '', '', '', '2,5'], // sin CEDEARs
  ['m0007', '10/06/2024', 'Ratio', 'MSFT', '-4', '', '150', '1300', '', '60'], // reverse split, con comisión
  ['m0008', '31/12/2025', 'Compra', 'VIST', '3', '15000', '0', '1450', '', ''], // sin comisión
  ['m0009', '30/13/2026', 'Compra', 'KO', '1', '20000', '', '1200', '', ''], // con error: no se exporta
]
const CAT = [
  ['KO', 'Coca-Cola', 'Consumo', 'United States', '2,5'],
  ['MSFT', 'Microsoft "Corp"; & <Co>', 'Tecnología', 'United States', '60'],
  ['VIST', 'Vista Energy', 'Energía', 'Mexico', '1'],
  ['SINMOV', 'Papel sin movimientos', 'Ñandú', 'Argentina', '0,5'],
]
const REL = [['NVDA'], ['GLD']]

function lectura() {
  return leerTablas({
    'movimientos.csv': escribirCSV(COLUMNAS['movimientos.csv'], MOV),
    'catalogo.csv': escribirCSV(COLUMNAS['catalogo.csv'], CAT),
    'relleno.csv': escribirCSV(COLUMNAS['relleno.csv'], REL),
    'ajustes.csv': escribirCSV(COLUMNAS['ajustes.csv'], [['comision_pct', '0,8']]),
  })
}
const sinId = (m: MovApp) => ({ ...m, id: '' })

describe('exportar a Excel', () => {
  it('exportar e importar da los mismos datos (movimientos, catálogo y relleno)', async () => {
    const l = lectura()
    const x = exportarXlsx(l)
    expect(x).toMatchObject({ movimientos: 8, papeles: 4, relleno: 2, conError: 1 })
    const hojas = (await leerHojas(x.bytes)).hojas
    expect([...hojas.keys()]).toEqual(['Movimientos', 'Catálogo', 'Relleno'])
    const d = procesarPlanilla(hojas)
    expect(d.errores).toEqual([])
    const imp = importarPlanilla(d, 0.8)
    expect(imp.descartados).toEqual([])
    expect(imp.papelesDescartados).toBe(0)
    const validos = l.tablas.movimientos.filter((_, i) => !l.datos.movimientos[i].conError)
    expect(imp.tablas.movimientos.map(sinId)).toEqual(validos.map(sinId))
    expect(imp.tablas.catalogo).toEqual(l.tablas.catalogo)
    expect(imp.tablas.relleno).toEqual(l.tablas.relleno)
  })
  it('las fechas van como fecha de Excel (dd/mm/yyyy) y los títulos en la primera fila', async () => {
    const hojas = (await leerHojas(exportarXlsx(lectura()).bytes)).hojas
    const mov = hojas.get('Movimientos')!
    expect(mov[0]).toEqual(['Fecha', 'CCL', 'Ticker', 'Precio', 'Cantidad', 'Comision', 'Operación', 'Dividendo USD', 'Ratio nuevo'])
    expect(mov[1][0]).toEqual(new Date(Date.UTC(2024, 0, 10)))
    expect(hojas.get('Catálogo')![0]).toEqual(['Ticker', 'Name', 'Ratio', 'Industry', 'Location'])
    expect(hojas.get('Relleno')).toEqual([['Relleno'], ['NVDA'], ['GLD']])
  })
  it('nombre del archivo', () => expect(nombreExportacion('2026-12-24')).toBe('inversiones-2026-12-24.xlsx'))
})
