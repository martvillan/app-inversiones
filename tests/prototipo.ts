// Datos inventados del prototipo (docs/prototipo.html), tomados ejecutando
// su propio código: catálogo, movimientos, precios y dividendos de SPY.
import { readFileSync } from 'node:fs'

export interface Prototipo {
  CAT: Record<string, [string, string, string, number]>
  MOV: { date: string; op: string; t: string; q?: number; ars?: number; com?: number; ccl: number; usd?: number; ratio?: boolean }[]
  SPYDIV: [string, number][]
  at: (t: string, d: string) => number
  NOW: { P: Record<string, Record<string, number>>; sales: { res: number }[] }
  SNAP: { d: string; P: Record<string, Record<string, number>> }[]
  HOY: string
}

export function prototipo(): Prototipo {
  const html = readFileSync('docs/prototipo.html', 'utf8')
  const desde = html.indexOf('/* ================= Datos inventados')
  const fin = html.indexOf('\n', html.indexOf('const SNAP'))
  return new Function(`${html.slice(desde, fin)}; return { CAT, MOV, SPYDIV, at, NOW, SNAP, HOY };`)() as Prototipo
}
