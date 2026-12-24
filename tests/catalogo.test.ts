// Catálogo, sectores y relleno editables: países, sectores, validación,
// «Pegar varios» y los archivos que se escriben. Todo con datos inventados.
import { describe, expect, it } from 'vitest'
import {
  buscarPaises,
  catalogoConPegados,
  catalogoTras,
  claveTexto,
  paisEnIngles,
  pegarPapeles,
  pegarRelleno,
  renombrarSector,
  rellenoBase,
  sectores,
  textoRelleno,
  validarPapel,
  type BorradorPapel,
} from '../src/datos/catalogo'
import { escribirCSV, leerCSV } from '../src/datos/csv'
import { COLUMNAS, leerTablas, type LecturaTablas } from '../src/datos/tablas'
import { RELLENO } from '../src/relleno'

const CAT = [
  ['KO', 'Coca-Cola', 'Consumo', 'United States', '5'],
  ['MSFT', 'Microsoft', 'Tecnología', 'United States', '30'],
  ['AAPL', 'Apple', 'tecnologia', 'United States', '20'],
  ['ASML', 'ASML Holding', 'Tecnología', 'Netherlands', '146'],
  ['VIST', 'Vista Energy', 'Energía', 'Argentina', '3'],
]
const MOV = [['m0001', '10/01/2026', 'Compra', 'KO', '10', '20000', '160', '1200', '', '']]

function lectura(cat = CAT, relleno?: string[]): LecturaTablas {
  return leerTablas({
    'movimientos.csv': escribirCSV(COLUMNAS['movimientos.csv'], MOV),
    'catalogo.csv': escribirCSV(COLUMNAS['catalogo.csv'], cat),
    ...(relleno ? { 'relleno.csv': escribirCSV(COLUMNAS['relleno.csv'], relleno.map((t) => [t])) } : {}),
  })
}
const filas = (t: string) => leerCSV(t).filas.map((f) => f.campos)
const b = (x: Partial<BorradorPapel>): BorradorPapel => ({ ticker: 'NVDA', empresa: 'NVIDIA', sector: 'Tecnología', pais: 'United States', ratio: '24', ...x })
const textos = (r: ReturnType<typeof validarPapel>) => r.mensajes.map((m) => `${m.tipo} ${m.campo}: ${m.texto}`)

describe('países', () => {
  it('se reconocen en inglés, en español y abreviados; se guardan en inglés', () => {
    expect(paisEnIngles('Estados Unidos')).toBe('United States')
    expect(paisEnIngles('EE.UU.')).toBe('United States')
    expect(paisEnIngles('usa')).toBe('United States')
    expect(paisEnIngles('Países Bajos')).toBe('Netherlands')
    expect(paisEnIngles('Reino Unido')).toBe('United Kingdom')
    expect(paisEnIngles('Rep. Checa')).toBeNull()
    expect(paisEnIngles('República Checa')).toBe('Czech Republic')
    expect(paisEnIngles('Narnia')).toBeNull()
  })
  it('búsqueda: por cualquier nombre; sin búsqueda, los ya usados primero', () => {
    const r = buscarPaises('alem', [])
    expect(r[0]).toMatchObject({ pais: { ingles: 'Germany' }, coincide: 'Alemania' })
    expect(buscarPaises('uk', [])[0].pais.ingles).toBe('United Kingdom')
    expect(buscarPaises('brasil', [])[0]).toMatchObject({ pais: { ingles: 'Brazil' }, coincide: 'Brasil' })
    const todos = buscarPaises('', ['United States', 'Argentina'])
    expect(todos.slice(0, 2).map((x) => x.pais.ingles)).toEqual(['Argentina', 'United States'])
    expect(todos[0].usado).toBe(true)
    expect(todos.length).toBeGreaterThan(150)
    // Entre dos que empiezan igual, primero el ya usado.
    expect(buscarPaises('united', ['United Kingdom'])[0].pais.ingles).toBe('United Kingdom')
  })
})

describe('sectores', () => {
  it('mayúsculas y tildes no cuentan; se muestra la escritura más usada', () => {
    expect(sectores(lectura())).toEqual([
      { nombre: 'Consumo', papeles: 1 },
      { nombre: 'Energía', papeles: 1 },
      { nombre: 'Tecnología', papeles: 3 },
    ])
    expect(claveTexto(' Tecnología  ')).toBe(claveTexto('TECNOLOGIA'))
  })
  it('renombrar: todos sus papeles, en un solo archivo', () => {
    const r = renombrarSector(lectura(), 'Tecnología', 'Tech')
    expect(r).toMatchObject({ papeles: 3, unir: null, nombre: 'Tech' })
    expect(filas(r.texto).map((f) => f[2])).toEqual(['Consumo', 'Tech', 'Tech', 'Tech', 'Energía'])
  })
  it('unir: renombrar a uno que ya existe los junta, con su escritura', () => {
    const r = renombrarSector(lectura(), 'Energía', 'consumo')
    expect(r).toMatchObject({ papeles: 1, unir: { nombre: 'Consumo', papeles: 1 }, nombre: 'Consumo' })
    expect(filas(r.texto).map((f) => f[2])).toEqual(['Consumo', 'Tecnología', 'tecnologia', 'Tecnología', 'Consumo'])
  })
  it('cambiar solo mayúsculas o tildes unifica la escritura', () => {
    const r = renombrarSector(lectura(), 'Tecnología', 'TECNOLOGÍA')
    expect(r.unir).toBeNull()
    expect(filas(r.texto).map((f) => f[2])).toEqual(['Consumo', 'TECNOLOGÍA', 'TECNOLOGÍA', 'TECNOLOGÍA', 'Energía'])
  })
})

describe('papel', () => {
  const l = lectura()
  it('nuevo correcto: país en inglés y sector con la escritura existente', () => {
    const r = validarPapel(b({ pais: 'Estados Unidos', sector: 'TECNOLOGIA', ratio: '24:1', ticker: 'nvda' }), l, null, true)
    expect(textos(r)).toEqual([])
    expect(r.papel).toEqual({ ticker: 'NVDA', empresa: 'NVIDIA', sector: 'Tecnología', pais: 'United States', ratio: 24 })
  })
  it('errores y avisos', () => {
    expect(textos(validarPapel(b({ ticker: 'KO' }), l, null, true))).toEqual(['error ticker: KO ya está en el catálogo.'])
    expect(textos(validarPapel(b({ ticker: 'A B' }), l, null, true))).toEqual(['error ticker: Solo letras, números, punto o guion (hasta 12).'])
    expect(textos(validarPapel(b({ pais: 'Narnia', ratio: '0', sector: 'Salud' }), l, null, true))).toEqual([
      'aviso sector: Sector nuevo: Salud.',
      'error pais: «Narnia» no es un país de la lista.',
      'error ratio: Tiene que ser mayor que cero.',
    ])
    expect(textos(validarPapel(b({ ticker: '', empresa: '', sector: '', pais: '', ratio: '' }), l, null, false))).toEqual([])
    expect(textos(validarPapel(b({ ticker: '', empresa: '', sector: '', pais: '', ratio: '' }), l, null, true))).toHaveLength(5)
  })
  it('editar: el ticker no cambia si tiene movimientos; sin movimientos, sí', () => {
    expect(textos(validarPapel(b({ ticker: 'KOO', empresa: 'Coca-Cola' }), l, 'KO', true))).toEqual(['error ticker: KO tiene movimientos: el ticker no se cambia.'])
    expect(validarPapel(b({ ticker: 'MSFT2', empresa: 'Microsoft' }), l, 'MSFT', true).papel?.ticker).toBe('MSFT2')
    expect(validarPapel(b({ ticker: 'KO', empresa: 'The Coca-Cola Co' }), l, 'KO', true).papel?.empresa).toBe('The Coca-Cola Co')
  })
  it('archivo: alta al final, cambio en su lugar, baja; las demás filas como se leyeron', () => {
    const p = validarPapel(b({}), l, null, true).papel!
    expect(filas(catalogoTras(l, { papel: p }))).toEqual([...CAT, ['NVDA', 'NVIDIA', 'Tecnología', 'United States', '24']])
    const e = { ...p, ticker: 'MSFT', empresa: 'Microsoft Corp' }
    expect(filas(catalogoTras(l, { papel: e, original: 'MSFT' }))[1]).toEqual(['MSFT', 'Microsoft Corp', 'Tecnología', 'United States', '24'])
    expect(filas(catalogoTras(l, { borrar: 'AAPL' })).map((f) => f[0])).toEqual(['KO', 'MSFT', 'ASML', 'VIST'])
    expect(() => catalogoTras(l, { borrar: 'ZZZ' })).toThrow('ZZZ ya no está en el catálogo.')
  })
})

describe('pegar varios', () => {
  const l = lectura()
  it('tabulación, «;» o comas; error o aviso por fila', () => {
    const r = pegarPapeles(
      [
        'Ticker\tEmpresa\tSector\tPaís\tRatio',
        'NVDA\tNVIDIA\ttecnología\tEstados Unidos\t24:1',
        'RDDT;Reddit;Comunicación;USA;10',
        'ARM,Arm Holdings,comunicacion,UK,20',
        'KO\tCoca-Cola\tConsumo\tUnited States\t5',
        'NVDA\tOtra\tTecnología\tUnited States\t1',
        'XX\tSin país\tConsumo\tNarnia\t1',
        'YY\tCorta',
        '',
        'ZZ\tRatio mal\tConsumo\tChile\tdiez',
      ].join('\n'),
      l,
    )
    expect(r.map((f) => [f.linea, f.papel?.ticker ?? null, f.errores, f.avisos])).toEqual([
      [2, 'NVDA', [], []],
      [3, 'RDDT', [], ['Sector nuevo: Comunicación.']],
      [4, 'ARM', [], []],
      [5, null, ['KO ya está en el catálogo.'], []],
      [6, null, ['NVDA está repetido (línea 2).'], []],
      [7, null, ['País no reconocido: «Narnia».'], []],
      [8, null, ['Faltan columnas: Ticker, Empresa, Sector, País, Ratio.'], []],
      [10, null, ['Ratio no válido: «diez».'], []],
    ])
    expect(r[0].papel).toEqual({ ticker: 'NVDA', empresa: 'NVIDIA', sector: 'Tecnología', pais: 'United States', ratio: 24 })
    // El segundo con el mismo sector nuevo usa la misma escritura (sin aviso).
    expect(r[2].papel).toMatchObject({ sector: 'Comunicación', pais: 'United Kingdom' })
    expect(filas(catalogoConPegados(l, r)).map((f) => f[0])).toEqual(['KO', 'MSFT', 'AAPL', 'ASML', 'VIST', 'NVDA', 'RDDT', 'ARM'])
  })
})

describe('relleno', () => {
  it('base: relleno.csv o, si falta o está vacío, la lista fija', () => {
    expect(rellenoBase(lectura(CAT, ['JNJ', 'PG']))).toEqual({ tickers: ['JNJ', 'PG'], fija: false })
    expect(rellenoBase(lectura())).toEqual({ tickers: [...RELLENO], fija: true })
    expect(rellenoBase(lectura(CAT, []))).toEqual({ tickers: [...RELLENO], fija: true })
  })
  it('pegar: nuevos, repetidos (aviso), inválidos (error) y papeles propios (aviso)', () => {
    expect(pegarRelleno('jnj, pg;PG  ko\nmal ticker!\nT', ['JNJ'], ['KO'])).toEqual({
      nuevos: ['PG', 'KO', 'MAL', 'T'],
      errores: ['Ticker no válido: «TICKER!».'],
      avisos: ['JNJ ya está en el relleno.', 'PG ya está en el relleno.', 'KO es un papel de tu cartera: no se usa como relleno mientras tengas movimientos.'],
    })
    expect(filas(textoRelleno(['JNJ', 'PG']))).toEqual([['JNJ'], ['PG']])
  })
})
