// Ayudantes comunes de las pruebas de pantallas (datos inventados y fuentes simuladas).
import { expect, test, type Page } from '@playwright/test'
import { ARCHIVOS, importarPlanilla, textoArchivo } from '../../src/datos/tablas'
import { procesarPlanilla } from '../../src/planilla'
import { leerHojas } from '../../src/xlsx'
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

/** Los archivos de la app (CSV) con los datos de un Excel, como los escribe «Importar desde Excel». */
export async function archivosDe(xlsx: Uint8Array): Promise<{ name: string; mimeType: string; buffer: Buffer }[]> {
  const imp = importarPlanilla(procesarPlanilla((await leerHojas(xlsx)).hojas))
  return ARCHIVOS.map((n) => ({ name: n, mimeType: 'text/csv', buffer: Buffer.from(textoArchivo(n, imp.tablas)) }))
}

/**
 * Navegador sin escritura (como Firefox): sin showDirectoryPicker. La app
 * muestra los archivos de datos que se eligen, solo para mirar.
 */
export async function sinEscritura(page: Page) {
  await page.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).showDirectoryPicker
    delete (Window.prototype as unknown as Record<string, unknown>).showDirectoryPicker
  })
}

/** En un navegador sin escritura, elige estos archivos de datos desde la pantalla de inicio. */
export async function mirarArchivos(page: Page, archivos: { name: string; mimeType: string; buffer: Buffer }[]) {
  await sinEscritura(page)
  await page.goto('/')
  const [selector] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-archivos-inicio')])
  await selector.setFiles(archivos)
}

/** Los datos del prototipo (o de otro Excel), en un navegador sin escritura. */
export async function cargarDatos(page: Page, xlsx: Uint8Array = planillaPrototipo()) {
  await mirarArchivos(page, await archivosDe(xlsx))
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

