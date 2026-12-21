// Tema de la app (Configuración): Oscuro u OLED. Cambia los colores de fondo
// y el de la barra de estado de Android (meta theme-color).
import type { Prefs } from './estado'

export const COLOR_BARRA: Record<Prefs['tema'], string> = { oscuro: '#16161a', oled: '#000000' }

export function aplicarTema(tema: Prefs['tema']) {
  if (tema === 'oled') document.documentElement.dataset.tema = 'oled'
  else delete document.documentElement.dataset.tema
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLOR_BARRA[tema])
  document.querySelectorAll<HTMLButtonElement>('#tema button').forEach((b) => b.classList.toggle('on', b.dataset.tema === tema))
}
