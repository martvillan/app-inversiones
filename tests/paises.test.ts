// País del Catálogo → código del mapa, en inglés o en español.
import { describe, expect, it } from 'vitest'
import { codigoPais, NOMBRES } from '../src/paises'
import { paisesNoReconocidos, type Papel } from '../src/modelo'

/** Datos del mapa mundial (jsvectormap), los mismos que usa la app. */
async function nombresDelMapa(): Promise<[string, string][]> {
  const g = globalThis as unknown as { jsVectorMap?: unknown }
  let paths: Record<string, { name: string }> = {}
  g.jsVectorMap = { addMap: (_n: string, m: { paths: typeof paths }) => (paths = m.paths) }
  // @ts-expect-error archivo de datos sin tipos
  await import('jsvectormap/dist/maps/world.js')
  delete g.jsVectorMap
  return Object.entries(paths).map(([k, p]) => [k, p.name])
}

// Lista amplia, como puede venir en un catálogo de CEDEARs: en inglés y en
// español, con mayúsculas, tildes y puntos variados.
const AMPLIA: [string, string][] = [
  ['United States', 'US'], ['United States of America', 'US'], ['UNITED STATES', 'US'], ['USA', 'US'], ['U.S.', 'US'],
  ['Estados Unidos', 'US'], ['EE.UU.', 'US'], ['EEUU', 'US'], ['ee. uu.', 'US'],
  ['United Kingdom', 'GB'], ['UK', 'GB'], ['Great Britain', 'GB'], ['England', 'GB'], ['Reino Unido', 'GB'],
  ['China', 'CN'], ['Brazil', 'BR'], ['Brasil', 'BR'], ['Netherlands', 'NL'], ['The Netherlands', 'NL'],
  ['Países Bajos', 'NL'], ['Holanda', 'NL'], ['Taiwan', 'TW'], ['Taiwán', 'TW'], ['Japan', 'JP'], ['Japón', 'JP'],
  ['Canada', 'CA'], ['Canadá', 'CA'], ['Germany', 'DE'], ['Alemania', 'DE'], ['France', 'FR'], ['Francia', 'FR'],
  ['Switzerland', 'CH'], ['Suiza', 'CH'], ['Ireland', 'IE'], ['Irlanda', 'IE'], ['India', 'IN'],
  ['South Korea', 'KR'], ['Korea', 'KR'], ['Republic of Korea', 'KR'], ['Corea del Sur', 'KR'],
  ['Mexico', 'MX'], ['México', 'MX'], ['Chile', 'CL'], ['Israel', 'IL'], ['Denmark', 'DK'], ['Dinamarca', 'DK'],
  ['Sweden', 'SE'], ['Suecia', 'SE'], ['Norway', 'NO'], ['Spain', 'ES'], ['España', 'ES'], ['Italy', 'IT'],
  ['Australia', 'AU'], ['South Africa', 'ZA'], ['Sudáfrica', 'ZA'], ['Belgium', 'BE'], ['Bélgica', 'BE'],
  ['Finland', 'FI'], ['Colombia', 'CO'], ['Peru', 'PE'], ['Perú', 'PE'], ['Luxembourg', 'LU'], ['Luxemburgo', 'LU'],
  ['Kazakhstan', 'KZ'], ['Kazajistán', 'KZ'], ['Argentina', 'AR'], ['Uruguay', 'UY'], ['Russia', 'RU'],
  ['Indonesia', 'ID'], ['Turkey', 'TR'], ['Türkiye', 'TR'], ['New Zealand', 'NZ'], ['Austria', 'AT'],
  ['Portugal', 'PT'], ['Greece', 'GR'], ['Poland', 'PL'], ['Vietnam', 'VN'], ['Thailand', 'TH'],
  ['Philippines', 'PH'], ['Malaysia', 'MY'], ['Saudi Arabia', 'SA'], ['Egypt', 'EG'], ['Panama', 'PA'],
  ['Puerto Rico', 'PR'], ['Bahamas', 'BS'], ['Czech Republic', 'CZ'], ['United Arab Emirates', 'AE'],
  // Sin dibujo en el mapa, pero reconocidos.
  ['Hong Kong', 'HK'], ['Singapore', 'SG'], ['Singapur', 'SG'], ['Bermuda', 'BM'], ['Cayman Islands', 'KY'],
  ['Jersey', 'JE'], ['Guernsey', 'GG'], ['Macau', 'MO'], ['Monaco', 'MC'], ['Malta', 'MT'], ['Curaçao', 'CW'],
]

describe('países', () => {
  it('reconoce la lista amplia, en inglés y en español, sin distinguir mayúsculas ni tildes', () => {
    expect(AMPLIA.filter(([n, c]) => codigoPais(n) !== c)).toEqual([])
    expect(codigoPais('  estados   UNIDOS ')).toBe('US')
  })
  it('reconoce todos los nombres del mapa', async () => {
    const mapa = await nombresDelMapa()
    expect(mapa.length).toBeGreaterThan(170)
    expect(mapa.filter(([k, n]) => codigoPais(n) !== k)).toEqual([])
  })
  it('ningún nombre apunta a dos países', () => {
    for (const [codigo, nombres] of Object.entries(NOMBRES)) for (const n of nombres.split('|')) expect([n, codigoPais(n)]).toEqual([n, codigo])
  })
  it('un país inventado no se reconoce y se avisa, con sus papeles', () => {
    expect(codigoPais('Narnia')).toBeNull()
    const papel = (ticker: string, pais: string) => ({ ticker, pais }) as Papel
    const cat = new Map([['AAA', papel('AAA', 'Narnia')], ['BBB', papel('BBB', 'United States')], ['CCC', papel('CCC', 'Narnia')], ['DDD', papel('DDD', '')]])
    expect(paisesNoReconocidos(['CCC', 'AAA', 'BBB', 'AAA', 'DDD'], cat)).toEqual([
      'País no reconocido: «Narnia» (papeles: AAA, CCC). Corregilo en la columna Location del Catálogo, en inglés o en español; mientras tanto no se pinta en el mapa.',
      'País no reconocido: (vacío) (papeles: DDD). Corregilo en la columna Location del Catálogo, en inglés o en español; mientras tanto no se pinta en el mapa.',
    ])
  })
})
