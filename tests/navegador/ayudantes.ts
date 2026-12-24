// Ayudantes comunes de las pruebas de pantallas (datos inventados y fuentes simuladas).
import { expect, test, type Page } from '@playwright/test'
import { P, planillaPrototipo, simularFuentes, type OpcionesHistorial } from './simulacion'

const CAPTURAS = process.env.CAPTURAS // carpeta para guardar capturas (opcional)
export const HOY = new Date(`${P.HOY}T12:00:00-03:00`)

export async function preparar(page: Page, sinPrecio: string[] = [], oh: OpcionesHistorial = {}) {
  const errores: string[] = []
  page.on('pageerror', (e) => errores.push(String(e)))
  page.on('console', (m) => {
    if (/Content Security Policy|violates/.test(m.text())) errores.push(m.text())
  })
  await page.clock.setFixedTime(HOY)
  await page.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).showOpenFilePicker
    delete (Window.prototype as unknown as Record<string, unknown>).showOpenFilePicker
  })
  const contadores = await simularFuentes(page, sinPrecio, oh)
  return { errores, contadores }
}

export async function cargarPlanilla(page: Page, paises?: Record<string, string>) {
  await page.goto('/')
  const [selector] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-elegir-inicio')])
  await selector.setFiles({ name: 'cartera.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(planillaPrototipo(paises)) })
  await expect(page.locator('#v-cartera')).toBeVisible()
}

/**
 * Espera a que la app haya GUARDADO el envío de `n` pedidos a Tiingo (no solo
 * que los haya mandado): el estado se guarda después de guardar las
 * respuestas de cada lote. Recargar antes corta el último lote a medio
 * guardar, y esos papeles se vuelven a pedir en la vuelta siguiente.
 */
export const esperarEnvioGuardado = (page: Page, n: number) =>
  expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((ok) => {
            const r = indexedDB.open('app-inversiones')
            r.onsuccess = () => {
              const g = r.result.transaction('kv', 'readonly').objectStore('kv').get('tiingo')
              g.onsuccess = () => {
                r.result.close()
                ok(g.result?.ultimoEnvio?.pedidos ?? 0)
              }
            }
          }),
      ),
    )
    .toBe(n)

/** Abre Ajustes (engranaje) y, si se pide, una de sus páginas. */
export async function abrirAjustes(page: Page, pagina?: string) {
  await page.click('#btn-ajustes')
  if (pagina) await page.click(`#hoja-ajustes [data-pag="ajustes"] [data-ir="${pagina}"]`)
}

export const captura = async (page: Page, nombre: string, completa = true) => {
  if (CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/${test.info().project.name}-${nombre}.png`, fullPage: completa })
}

