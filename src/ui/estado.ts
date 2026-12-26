// Preferencias (localStorage) y filtros de Análisis (en memoria).

export type Pestana = 'cartera' | 'analisis' | 'dividendos'
export interface Prefs {
  moneda: 'USD' | 'ARS'
  pestana: Pestana
  orden: 'az' | 'tamano' | 'resultado'
  conDiv: boolean
  cierre: 'm' | 'a'
  anio: string // 'todos' o yyyy
  mes: number | null
  /** Orden de la tabla «Por papel» de Dividendos. */
  ordenDiv: 'papel' | 'total' | 'meses' | 'rendimiento'
  ordenDivInvertido: boolean
  tema: 'oscuro' | 'oled'
}

const CLAVE = 'cedears-prefs'
export const prefs: Prefs = { moneda: 'USD', pestana: 'cartera', orden: 'tamano', conDiv: false, cierre: 'a', anio: 'todos', mes: null, ordenDiv: 'papel', ordenDivInvertido: false, tema: 'oscuro' }

export function cargarPrefs() {
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Partial<Prefs>
    if (g.moneda === 'USD' || g.moneda === 'ARS') prefs.moneda = g.moneda
    if (g.pestana === 'cartera' || g.pestana === 'analisis' || g.pestana === 'dividendos') prefs.pestana = g.pestana
    if (g.orden === 'az' || g.orden === 'tamano' || g.orden === 'resultado') prefs.orden = g.orden
    if (typeof g.conDiv === 'boolean') prefs.conDiv = g.conDiv
    if (g.cierre === 'm' || g.cierre === 'a') prefs.cierre = g.cierre
    if (typeof g.anio === 'string') prefs.anio = g.anio
    if (g.ordenDiv === 'papel' || g.ordenDiv === 'total' || g.ordenDiv === 'meses' || g.ordenDiv === 'rendimiento') prefs.ordenDiv = g.ordenDiv
    if (typeof g.ordenDivInvertido === 'boolean') prefs.ordenDivInvertido = g.ordenDivInvertido
    if (g.tema === 'oscuro' || g.tema === 'oled') prefs.tema = g.tema
  } catch {
    // preferencias dañadas: se usan las de fábrica
  }
}

export function guardarPrefs() {
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ ...prefs, mes: null }))
  } catch {
    // sin localStorage: no se recuerdan
  }
}

export type Periodo = 'todo' | 'anio' | '12' | '6'
export const filtros = {
  periodo: 'todo' as Periodo,
  estado: '' as '' | 'act' | 'cer',
  sectores: [] as string[],
  paises: [] as string[],
  papeles: [] as string[],
}
