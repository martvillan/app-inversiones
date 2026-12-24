// Carga y edición de movimientos: validación, tenencia, comisión, ids, ratio
// del catálogo y los archivos que se escriben. Todo con datos inventados.
import { describe, expect, it } from 'vitest'
import { escribirCSV, leerCSV } from '../src/datos/csv'
import {
  ajustesConComision,
  archivosTras,
  comisionDe,
  erroresAlBorrar,
  leerNumeroForm,
  nuevoId,
  numeroForm,
  ratioCatalogoTras,
  tenenciaEn,
  validar,
  type Borrador,
  type ContextoCarga,
} from '../src/datos/movimientos'
import { COLUMNAS, leerTablas, type LecturaTablas } from '../src/datos/tablas'

const HOY = '2026-06-15'
const MOV = [
  ['m0001', '10/01/2026', 'Compra', 'KO', '10', '20000', '160', '1200', '', ''],
  ['m0002', '15/02/2026', 'Compra', 'MSFT', '4', '30000', '240', '1250', '', ''],
  ['m0003', '01/03/2026', 'Venta', 'KO', '4', '22000', '140,8', '1300', '', ''],
  ['m0004', '20/03/2026', 'Dividendo', 'KO', '', '', '', '', '1,5', ''],
  ['m0005', '30/13/2026', 'Compra', 'KO', '1', '20000', '', '1200', '', ''], // con error: fecha
  ['m0006', '10/04/2026', 'Ratio', 'MSFT', '4', '', '', '', '', '60'],
]
const CAT = [
  ['KO', 'Coca-Cola', 'Consumo', 'United States', '5'],
  ['MSFT', 'Microsoft', 'Tecnología', 'United States', '60'],
  ['AAPL', 'Apple', 'Tecnología', 'United States', '20'],
]

function lectura(mov = MOV, cat = CAT): LecturaTablas {
  return leerTablas({
    'movimientos.csv': escribirCSV(COLUMNAS['movimientos.csv'], mov),
    'catalogo.csv': escribirCSV(COLUMNAS['catalogo.csv'], cat),
    'ajustes.csv': escribirCSV(COLUMNAS['ajustes.csv'], [['comision_pct', '0,8'], ['otra', 'x']]),
  })
}

function contexto(l: LecturaTablas, precio: number | null = 4000, ccl: number | null = 1300): ContextoCarga {
  return {
    hoy: HOY,
    catalogo: new Map(l.tablas.catalogo.map((p) => [p.ticker, { ticker: p.ticker, empresa: p.empresa, ratio: p.ratio }])),
    movimientos: l.tablas.movimientos,
    validos: l.datos.movimientos.map((m) => !m.conError),
    precioCedear: () => precio,
    ccl: () => ccl,
  }
}

const borrador = (b: Partial<Borrador>): Borrador => ({
  operacion: 'Compra', fecha: HOY, ticker: 'KO', cantidad: '', precio: '', ccl: '', comision: '', dividendo: '', ratioNuevo: '', ...b,
})
const textos = (r: ReturnType<typeof validar>) => r.mensajes.map((m) => `${m.tipo} ${m.campo}: ${m.texto}`)

describe('números del formulario', () => {
  it('acepta coma o punto decimal y miles con punto', () => {
    expect(leerNumeroForm('1.234,56')).toBe(1234.56)
    expect(leerNumeroForm('1234,56')).toBe(1234.56)
    expect(leerNumeroForm('1234.56')).toBe(1234.56)
    expect(leerNumeroForm('1.748')).toBe(1748)
    expect(leerNumeroForm('1.5')).toBe(1.5)
    expect(leerNumeroForm('$ 1.200')).toBe(1200)
    expect(leerNumeroForm(' ')).toBeNull()
    expect(leerNumeroForm('12a')).toBeNaN()
    expect(numeroForm(1748.5)).toBe('1748,5')
    expect(numeroForm(null)).toBe('')
  })
  it('comisión: precio × cantidad × %, al centavo (0,8% = 0,005 × 1,6)', () => {
    expect(comisionDe(23100, 5, 0.8)).toBe(924)
    expect(comisionDe(12345.67, 3, 0.8)).toBe(296.3)
    expect(comisionDe(100, 1, 0.8)).toBeCloseTo(100 * 0.005 * 1.6, 10)
  })
  it('id nuevo: el siguiente al mayor', () => {
    expect(nuevoId(lectura().tablas.movimientos)).toBe('m0007')
    expect(nuevoId([])).toBe('m0001')
  })
})

describe('tenencia y validación', () => {
  const l = lectura()
  const ctx = contexto(l)
  it('tenencia a una fecha (sin las filas con error; el Ratio suma)', () => {
    expect(tenenciaEn(ctx.movimientos, ctx.validos, 'KO', '2026-02-28')).toBe(10)
    expect(tenenciaEn(ctx.movimientos, ctx.validos, 'KO', HOY)).toBe(6)
    expect(tenenciaEn(ctx.movimientos, ctx.validos, 'MSFT', HOY)).toBe(8)
    expect(tenenciaEn(ctx.movimientos, ctx.validos, 'KO', '2026-01-09')).toBe(0)
  })
  it('compra correcta: devuelve el movimiento', () => {
    const r = validar(borrador({ cantidad: '3', precio: '4.100', ccl: '1.300', comision: '98,4' }), ctx, true)
    expect(textos(r)).toEqual([])
    expect(r.mov).toEqual({ id: '', fecha: HOY, operacion: 'Compra', ticker: 'KO', cantidad: 3, precio: 4100, comision: 98.4, ccl: 1300, dividendo: null, ratioNuevo: null })
  })
  it('faltantes solo al guardar; papel fuera del catálogo y fecha futura', () => {
    expect(textos(validar(borrador({ ticker: '' }), ctx, false))).toEqual([])
    expect(textos(validar(borrador({ ticker: '' }), ctx, true))).toEqual([
      'error ticker: Elegí un papel del catálogo.',
      'error cantidad: Falta la cantidad.',
      'error precio: Falta el precio.',
      'error ccl: Falta el CCL.',
    ])
    expect(textos(validar(borrador({ ticker: 'XYZ', fecha: '2026-06-16' }), ctx, false))).toEqual(['error ticker: XYZ no está en el catálogo.', 'error fecha: La fecha no puede ser futura.'])
    expect(textos(validar(borrador({ cantidad: '1,5', precio: '0', comision: '-1' }), ctx, false))).toEqual([
      'error cantidad: Tiene que ser un número entero mayor que cero.',
      'error precio: Tiene que ser mayor que cero.',
      'error comision: No puede ser negativa.',
    ])
  })
  it('venta: error si supera la tenencia a esa fecha', () => {
    const v = (cantidad: string, fecha: string) => validar(borrador({ operacion: 'Venta', fecha, cantidad, precio: '4000', ccl: '1300' }), ctx, true)
    expect(v('6', HOY).mov).not.toBeNull()
    expect(textos(v('7', HOY))).toEqual(['error cantidad: Al 15/06/2026 tenés 6 CEDEARs de KO: no podés vender más.'])
    expect(textos(v('1', '2026-01-05'))).toEqual(['error cantidad: Al 05/01/2026 tenés 0 CEDEARs de KO: no podés vender más.'])
  })
  it('editar una compra: error si deja una venta posterior sin tenencia', () => {
    const b = borrador({ id: 'm0001', fecha: '2026-01-10', cantidad: '3', precio: '4000', ccl: '1300' })
    expect(textos(validar(b, ctx, true))).toEqual(['error general: Con este cambio, la venta de KO del 01/03/2026 (4 CEDEARs) supera la tenencia de ese día (3).'])
    // Pasarla después de la venta, también.
    expect(validar({ ...b, cantidad: '10', fecha: '2026-03-05' }, ctx, true).mensajes[0].texto).toContain('la venta de KO del 01/03/2026')
    expect(validar({ ...b, cantidad: '10', fecha: '2026-01-11' }, ctx, true).mov).not.toBeNull()
  })
  it('borrar: error si deja una venta sin tenencia', () => {
    expect(erroresAlBorrar(ctx, 'm0001')).toEqual(['Sin este movimiento, la venta de KO del 01/03/2026 (4 CEDEARs) supera la tenencia de ese día (0).'])
    expect(erroresAlBorrar(ctx, 'm0003')).toEqual([])
  })
  it('una venta de más que ya venía en los datos no bloquea otros cambios', () => {
    const conVentaDeMas = lectura([...MOV, ['m0007', '01/05/2026', 'Venta', 'AAPL', '2', '1000', '', '1300', '', '']])
    const c = contexto(conVentaDeMas)
    expect(validar(borrador({ ticker: 'AAPL', cantidad: '1', precio: '4000', ccl: '1300' }), c, true).mov).not.toBeNull()
  })
  it('avisos de precio (15%) y CCL (25%), sin bloquear', () => {
    const r = validar(borrador({ cantidad: '1', precio: '4601', ccl: '1626' }), ctx, true)
    expect(textos(r)).toEqual([
      'aviso precio: Se aleja +15% del precio del CEDEAR de hoy ($ 4.000). ¿Es el papel correcto?',
      'aviso ccl: Muy distinto del CCL de hoy ($ 1.300).',
    ])
    expect(r.mov).not.toBeNull()
    expect(textos(validar(borrador({ cantidad: '1', precio: '4600', ccl: '1625' }), ctx, true))).toEqual([])
    expect(validar(borrador({ fecha: '2026-02-01', cantidad: '1', precio: '3000', ccl: '1300' }), ctx, true).mensajes[0].texto).toContain('en esa fecha')
    // Sin precio de referencia, sin aviso.
    expect(textos(validar(borrador({ cantidad: '1', precio: '99999', ccl: '1300' }), contexto(l, null), true))).toEqual([])
  })
  it('posible duplicado: mismo papel, día, operación y cantidad (o monto)', () => {
    expect(textos(validar(borrador({ fecha: '2026-01-10', cantidad: '10', precio: '20000', ccl: '1200' }), ctx, true))).toContain(
      'aviso general: Ya hay un movimiento igual ese día. ¿Es un duplicado?',
    )
    expect(textos(validar(borrador({ operacion: 'Dividendo', fecha: '2026-03-20', dividendo: '1,50' }), ctx, true))).toEqual([
      'aviso general: Ya hay un movimiento igual ese día. ¿Es un duplicado?',
    ])
    // El mismo movimiento editado no es duplicado de sí mismo.
    expect(textos(validar(borrador({ id: 'm0004', operacion: 'Dividendo', fecha: '2026-03-20', dividendo: '1,5' }), ctx, true))).toEqual([])
  })
  it('split o cambio de ratio: necesita tenencia; los cuatro casos sin aviso; split implícito raro, aviso', () => {
    expect(textos(validar(borrador({ operacion: 'Ratio', ticker: 'AAPL', cantidad: '3', ratioNuevo: '40' }), ctx, true))).toEqual([
      'error cantidad: Al 15/06/2026 no tenés CEDEARs de AAPL: un split o cambio de ratio necesita tenencia.',
    ])
    expect(validar(borrador({ operacion: 'Ratio', cantidad: '6', ratioNuevo: '10' }), ctx, true).mov).toMatchObject({ cantidad: 6, ratioNuevo: 10, precio: null })
    // KO: 6 CEDEARs a 5:1. (1) split 2:1 en EE.UU., 6 más y el ratio igual; (2) cambio de ratio a 10:1 con 6 más;
    // (3) split 2:1 y el ratio a 2,5:1 sin CEDEARs; (4) reverse split 1:2, 3 menos y el ratio igual.
    for (const [cantidad, ratioNuevo] of [['6', '5'], ['6', '10'], ['0', '2,5'], ['-3', '5']]) {
      const r = validar(borrador({ operacion: 'Ratio', cantidad, ratioNuevo }), ctx, true)
      expect(textos(r)).toEqual([])
      expect(r.mov?.cantidad).toBe(Number(cantidad))
    }
    // Un split implícito que no es n:1 ni 1:n: aviso.
    expect(textos(validar(borrador({ operacion: 'Ratio', cantidad: '6', ratioNuevo: '7' }), ctx, true))).toEqual([
      'aviso ratioNuevo: Con 6 → 12 CEDEARs y el ratio de 5:1 a 7:1, en EE.UU. sería un split 1,4286:1. ¿Son correctos los CEDEARs recibidos y el ratio nuevo?',
    ])
    expect(textos(validar(borrador({ operacion: 'Ratio', cantidad: '1,5', ratioNuevo: '5' }), ctx, true))).toEqual(['error cantidad: Tiene que ser un número entero (positivo, 0 o negativo).'])
  })
  it('reverse split: no puede dejar la tenencia en cero ni dejar sin tenencia una venta posterior', () => {
    expect(textos(validar(borrador({ operacion: 'Ratio', cantidad: '-6', ratioNuevo: '5' }), ctx, true))).toEqual([
      'error cantidad: Al 15/06/2026 tenés 6 CEDEARs de KO: un reverse split tiene que dejar al menos 1 (te quedarían 0).',
    ])
    // El 01/02 hay 10; un reverse split de 10 a 2 deja sin tenencia la venta de 4 del 01/03.
    expect(textos(validar(borrador({ operacion: 'Ratio', fecha: '2026-02-01', cantidad: '-8', ratioNuevo: '5' }), ctx, true))).toEqual([
      'error general: Con este cambio, la venta de KO del 01/03/2026 (4 CEDEARs) supera la tenencia de ese día (2).',
    ])
    expect(textos(validar(borrador({ operacion: 'Ratio', fecha: '2026-02-01', cantidad: '-5', ratioNuevo: '5' }), ctx, true))).toEqual([])
  })
})

describe('archivos que se escriben', () => {
  const l = lectura()
  const ctx = contexto(l)
  const nuevo = { id: 'm0007', fecha: HOY, operacion: 'Compra' as const, ticker: 'KO', cantidad: 3, precio: 4100, comision: 98.4, ccl: 1300, dividendo: null, ratioNuevo: null }
  const filas = (texto: string) => leerCSV(texto).filas.map((f) => f.campos)
  it('alta: al final; las demás filas, como se leyeron (también la que tiene error)', () => {
    const [[n, t]] = archivosTras(l, { mov: nuevo }, [])
    expect(n).toBe('movimientos.csv')
    expect(filas(t)).toEqual([...MOV, ['m0007', '15/06/2026', 'Compra', 'KO', '3', '4100', '98,4', '1300', '', '']])
    expect(t.endsWith('\r\nfin;7\r\n')).toBe(true)
  })
  it('edición en su lugar y baja', () => {
    const [[, t]] = archivosTras(l, { mov: { ...nuevo, id: 'm0002', ticker: 'MSFT' } }, [])
    expect(filas(t)[1]).toEqual(['m0002', '15/06/2026', 'Compra', 'MSFT', '3', '4100', '98,4', '1300', '', ''])
    expect(filas(t)).toHaveLength(6)
    const [[, b]] = archivosTras(l, { borrar: 'm0004' }, [])
    expect(filas(b).map((f) => f[0])).toEqual(['m0001', 'm0002', 'm0003', 'm0005', 'm0006'])
  })
  it('ratio: el último cambio de ratio actualiza el catálogo', () => {
    const ratio = { ...nuevo, operacion: 'Ratio' as const, ticker: 'KO', cantidad: 6, precio: null, comision: null, ccl: null, ratioNuevo: 10 }
    const cambios = ratioCatalogoTras(ctx, { mov: ratio })
    expect(cambios).toEqual([{ ticker: 'KO', antes: 5, despues: 10 }])
    const archivos = archivosTras(l, { mov: ratio }, cambios)
    expect(archivos.map(([n]) => n)).toEqual(['catalogo.csv', 'movimientos.csv'])
    expect(filas(archivos[0][1])).toEqual([CAT[0].map((x, i) => (i === 4 ? '10' : x)), CAT[1], CAT[2]])
    // Uno anterior al último no cambia el catálogo.
    expect(ratioCatalogoTras(ctx, { mov: { ...ratio, ticker: 'MSFT', fecha: '2026-04-01', ratioNuevo: 30 } })).toEqual([])
  })
  it('borrar el único cambio de ratio: el catálogo vuelve al ratio anterior (nuevo × antes ÷ después)', () => {
    expect(ratioCatalogoTras(ctx, { borrar: 'm0006' })).toEqual([{ ticker: 'MSFT', antes: 60, despues: 30 }])
    // Si el catálogo ya no tiene el ratio de ese cambio, no se toca.
    const otro = contexto(lectura(MOV, [CAT[0], ['MSFT', 'Microsoft', 'Tecnología', 'United States', '75'], CAT[2]]))
    expect(ratioCatalogoTras(otro, { borrar: 'm0006' })).toEqual([])
  })
  it('cargar y borrar un ratio de prueba deja el catálogo como estaba', () => {
    const ratio = { ...nuevo, operacion: 'Ratio' as const, cantidad: 6, precio: null, comision: null, ccl: null, ratioNuevo: 10 }
    const tras = leerTablas({
      'movimientos.csv': archivosTras(l, { mov: ratio }, [])[0][1],
      'catalogo.csv': archivosTras(l, { mov: ratio }, ratioCatalogoTras(ctx, { mov: ratio }))[0][1],
    })
    expect(ratioCatalogoTras(contexto(tras), { borrar: 'm0007' })).toEqual([{ ticker: 'KO', antes: 10, despues: 5 }])
  })
  it('comisión en ajustes.csv, sin tocar las otras filas', () => {
    expect(filas(ajustesConComision(l, 0.65))).toEqual([['comision_pct', '0,65'], ['otra', 'x']])
  })
})

describe('ratio del catálogo al borrar un split', () => {
  // KO: 6 CEDEARs; un split 2:1 en EE.UU. con 6 CEDEARs más y el ratio igual (5:1), como BKNG.
  const l = lectura([...MOV, ['m0007', '01/05/2026', 'Ratio', 'KO', '6', '', '', '', '', '5']])
  it('con el split de Tiingo de esa fecha, el ratio vuelve al de antes (5:1, no cambia)', () => {
    const ctx = { ...contexto(l), splitEn: () => 2 }
    expect(ratioCatalogoTras(ctx, { borrar: 'm0007' })).toEqual([])
  })
  it('sin splits conocidos, como antes: ratio × CEDEARs antes ÷ después', () => {
    expect(ratioCatalogoTras(contexto(l), { borrar: 'm0007' })).toEqual([{ ticker: 'KO', antes: 5, despues: 2.5 }])
  })
  it('split sin CEDEARs (0): con el split de Tiingo vuelve al ratio anterior', () => {
    const l0 = lectura([...MOV, ['m0007', '01/05/2026', 'Ratio', 'KO', '0', '', '', '', '', '2,5']], CAT.map((c) => (c[0] === 'KO' ? [...c.slice(0, 4), '2,5'] : c)))
    expect(ratioCatalogoTras({ ...contexto(l0), splitEn: () => 2 }, { borrar: 'm0007' })).toEqual([{ ticker: 'KO', antes: 2.5, despues: 5 }])
  })
})
