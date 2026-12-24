// Splits y cambios de ratio (especificación 5.1): los cuatro casos, con
// valores continuos antes y después en la evolución (recorrido diario), los
// cierres mensuales y contra SPY. Todo con datos inventados.
//
// En todos los casos la empresa vale lo mismo todo el año: el valor real de
// la tenencia es siempre u$s 200 (20 CEDEARs a 10:1, la acción a u$s 100 antes
// de cualquier split). Si el cálculo maneja bien el split o el cambio de
// ratio, ningún valor salta.
import { describe, expect, it } from 'vitest'
import { revisarRatios } from '../src/calculo/ratios'
import { resultadoPeriodo } from '../src/calculo/periodos'
import { recorrer } from '../src/calculo/historia'
import { escribirCSV } from '../src/datos/csv'
import { COLUMNAS, leerTablas } from '../src/datos/tablas'
import type { HistorialTicker } from '../src/fuentes/historial'
import { armarModelo } from '../src/modelo'
import type { PreciosGuardados } from '../src/precios'

const HOY = '2026-12-20'
const SPLIT = '2026-06-01' // split en EE.UU. (Tiingo)
const ACREDITADO = '2026-06-10' // fecha del «Split o cambio de ratio»
const CCL = 1000

function dias(desde: string, hasta: string): string[] {
  const r: string[] = []
  for (let t = Date.parse(desde); t <= Date.parse(hasta); t += 864e5) {
    const d = new Date(t)
    if (d.getUTCDay() % 6) r.push(d.toISOString().slice(0, 10))
  }
  return r
}

function historial(ticker: string, precio: (d: string) => number, splits: [string, number][]): HistorialTicker {
  return { ticker, rangos: [{ desde: '2025-12-01', hasta: '2026-12-19' }], cierres: dias('2025-12-01', '2026-12-19').map((d) => [d, precio(d)]), dividendos: [], splits }
}

interface Caso {
  nombre: string
  /** Factor del split en EE.UU. (1 = sin split). */
  split: number
  recibidos: number
  ratioNuevo: number
}

const CASOS: Caso[] = [
  { nombre: '1. split 2:1 en EE.UU., 20 CEDEARs más y el ratio igual (como BKNG)', split: 2, recibidos: 20, ratioNuevo: 10 },
  { nombre: '2. cambio de ratio del CEDEAR a 20:1, 20 CEDEARs más, sin split en EE.UU.', split: 1, recibidos: 20, ratioNuevo: 20 },
  { nombre: '3. split 2:1 en EE.UU. y BYMA cambia el ratio a 5:1, sin CEDEARs (0)', split: 2, recibidos: 0, ratioNuevo: 5 },
  { nombre: '4. reverse split 1:2 en EE.UU., 10 CEDEARs menos y el ratio igual', split: 0.5, recibidos: -10, ratioNuevo: 10 },
]

function modeloDe(c: Caso) {
  // Cierre sin ajustar de Tiingo: u$s 100 hasta el split, 100 ÷ factor después.
  const zz = historial('ZZ', (d) => (d < SPLIT || c.split === 1 ? 100 : 100 / c.split), c.split === 1 ? [] : [[SPLIT, c.split]])
  const spy = historial('SPY', () => 500, [])
  const l = leerTablas({
    'movimientos.csv': escribirCSV(COLUMNAS['movimientos.csv'], [
      // 20 CEDEARs a 10:1 = 2 acciones de u$s 100 = u$s 200 ($ 10.000 por CEDEAR con CCL 1000).
      ['m0001', '05/01/2026', 'Compra', 'ZZ', '20', '10000', '0', String(CCL), '', ''],
      ['m0002', '10/06/2026', 'Ratio', 'ZZ', String(c.recibidos), '', '', '', '', String(c.ratioNuevo).replace('.', ',')],
    ]),
    'catalogo.csv': escribirCSV(COLUMNAS['catalogo.csv'], [['ZZ', 'Papel de prueba', 'Prueba', 'United States', String(c.ratioNuevo).replace('.', ',')]]),
  })
  expect(l.datos.errores).toEqual([])
  const precios = { actualizadoEn: 0, ccl: { valor: CCL }, porTicker: { ZZ: { precio: 100 / c.split }, SPY: { precio: 500 } } } as unknown as PreciosGuardados
  const m = armarModelo({ datos: l.datos, precios, historial: new Map([['ZZ', zz], ['SPY', spy]]), serieCCL: [], hoy: HOY })
  return { m, zz }
}

describe('splits y cambios de ratio: los cuatro casos, sin saltos', () => {
  for (const c of CASOS)
    it(c.nombre, () => {
      const { m, zz } = modeloDe(c)
      expect(m.advertencias).toEqual([])
      // Evolución: cada día hábil alrededor del split y de la acreditación.
      for (const d of [...dias('2026-05-01', '2026-07-31'), HOY]) {
        const p = recorrer(m.movs, d, m.fuentes).posiciones.get('ZZ')!
        expect(p.valor, d).toBeCloseTo(200, 6)
        expect(p.spyValor, d).toBeCloseTo(200, 6)
        expect(p.cantidad, d).toBe(d < ACREDITADO ? 20 : 20 + c.recibidos)
      }
      // Cierres mensuales: el mismo valor, resultado del mes 0 y contra SPY 0.
      expect(m.cierres.length).toBe(12)
      m.cierres.forEach((x, i) => {
        const p = x.posiciones.get('ZZ')!
        expect(p.valor, x.fecha).toBeCloseTo(200, 6)
        expect(p.spyValor, x.fecha).toBeCloseTo(200, 6)
        if (i > 0) {
          expect(resultadoPeriodo(m.cierres[i - 1], x, () => true, false, false)!.resultado, x.fecha).toBeCloseTo(0, 6)
          expect(resultadoPeriodo(m.cierres[i - 1], x, () => true, true, false)!.resultado, x.fecha).toBeCloseTo(0, 6)
        }
      })
      // Cambios de ratio (Fuentes): el split de Tiingo queda asociado, sin aviso de «split sin compra a cero».
      const rev = revisarRatios(m.movs, c.ratioNuevo, zz.splits)
      expect(rev.splitsSinCambio).toEqual([])
      expect(rev.cambios).toHaveLength(1)
      expect(rev.cambios[0].ratioViejo).toBeCloseTo(10, 9)
    })

  it('notas de Cambios de ratio para cada caso', () => {
    expect(CASOS.map((c) => { const { m, zz } = modeloDe(c); return revisarRatios(m.movs, c.ratioNuevo, zz.splits).cambios[0].nota })).toEqual([
      'Split 2:1 en EE.UU.; acreditado 9 días después.',
      'Cambio de ratio del CEDEAR, sin split en EE.UU.',
      'Split 2:1 en EE.UU.; BYMA cambió el ratio y no se acreditaron CEDEARs; acreditado 9 días después.',
      'Reverse split 1:2 en EE.UU.; acreditado 9 días después.',
    ])
  })
})
