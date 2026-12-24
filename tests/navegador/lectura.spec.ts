// Lectura del Excel para importarlo (Ajustes › Importar desde Excel), en
// Chromium real con la app compilada: el mismo camino de código que en el
// celular (read-excel-file + fflate en su versión de navegador, con la CSP
// del sitio). Solo se lee: estas pruebas no importan.
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { planillaDe, planillaGrande, TITULOS_CAT, TITULOS_MOV, type Valor } from '../generar'

const GOOGLE = 'ejemplo/google-sheets-android.xlsx'
// Planilla de ejemplo en el formato real (fórmulas, ratio como duración, filas arrastradas).
const EJEMPLO = 'ejemplo/cartera-ejemplo.xlsx'

/** Corta los servicios externos: estas pruebas son solo de lectura del archivo. */
async function prepararPagina(page: Page, conAPI: boolean, bytes?: Uint8Array) {
  await page.route(/dolarapi|data912|argentinadatos|\/api\/precios|\/api\/historial/, (r) => r.abort())
  const errores: string[] = []
  page.on('pageerror', (e) => errores.push(String(e)))
  page.on('console', (m) => {
    if (/Content Security Policy|violates/.test(m.text())) errores.push(m.text())
  })
  if (conAPI) {
    // showOpenFilePicker simulado con un archivo real del OPFS: el handle es un
    // FileSystemFileHandle de verdad (se guarda en IndexedDB y se relee).
    await page.exposeFunction('__bytesPlanilla', () => Array.from(bytes ?? readFileSync(EJEMPLO)))
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>
      w.showOpenFilePicker = async () => {
        const dir = await navigator.storage.getDirectory()
        const h = await dir.getFileHandle('planilla.xlsx', { create: true })
        const esc = await h.createWritable()
        await esc.write(new Uint8Array(await (w.__bytesPlanilla as () => Promise<number[]>)()))
        await esc.close()
        return [h]
      }
    })
  } else {
    await page.addInitScript(() => {
      delete (window as unknown as Record<string, unknown>).showOpenFilePicker
      delete (Window.prototype as unknown as Record<string, unknown>).showOpenFilePicker
    })
  }
  return errores
}

async function elegir(page: Page, conAPI: boolean, archivo: { name: string; buffer: Buffer } | string = EJEMPLO) {
  // Sin datos guardados: «Importar desde Excel» en la pantalla de inicio, y ahí «Elegir Excel».
  await page.click('#btn-importar-inicio')
  if (conAPI) return page.click('#btn-importar-elegir')
  const [selector] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-importar-elegir')])
  await selector.setFiles(typeof archivo === 'string' ? archivo : { ...archivo, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

// Cada prueba corre en escritorio y en Android (Pixel 7): ver playwright.config.ts.
for (const conAPI of [true, false]) {
  const camino = conAPI ? 'con showOpenFilePicker' : 'con <input type="file">'

  test(`lee la planilla de Google Sheets ${camino}`, async ({ page }) => {
    const errores = await prepararPagina(page, conAPI)
    await page.goto('/')
    await elegir(page, conAPI)
    await expect(page.locator('#importar-mensaje')).toHaveText('Leído: 8 movimientos, 5 papeles en el catálogo.')
    await expect(page.locator('#btn-ver-diagnostico')).toBeHidden()
    await expect(page.locator('#btn-importar')).toBeEnabled()
    await expect(page.locator('#franja-errores')).toBeHidden()
    expect(errores).toEqual([])
  })

  test(`lee una planilla con una hoja de más de 512 KB ${camino}`, async ({ page }) => {
    const grande = planillaGrande()
    const errores = await prepararPagina(page, conAPI, grande)
    await page.goto('/')
    await elegir(page, conAPI, { name: 'grande.xlsx', buffer: Buffer.from(grande) })
    await expect(page.locator('#importar-mensaje')).toHaveText('Leído: 6000 movimientos, 5 papeles en el catálogo.', { timeout: 20_000 })
    expect(errores).toEqual([])
  })
}

test('un archivo dañado muestra el diagnóstico con la causa y la verificación del zip', async ({ page }) => {
  const errores = await prepararPagina(page, false)
  await page.goto('/')
  const cortado = readFileSync(GOOGLE).subarray(0, 4000)
  await elegir(page, false, { name: 'cortado.xlsx', buffer: cortado })
  // Ajustes › Importar desde Excel: el error, con el enlace al diagnóstico; no se puede importar.
  await expect(page.locator('#importar-mensaje')).toContainText('No se pudo leer "cortado.xlsx": ')
  await expect(page.locator('#btn-importar')).toBeDisabled()
  await page.click('#btn-ver-diagnostico')
  await expect(page.locator('#diagnostico-texto')).toBeVisible()
  const diag = await page.locator('#diagnostico-texto').innerText()
  expect(diag).toContain('Tamaño: 4.000 bytes')
  expect(diag).toMatch(/SHA-256: [0-9a-f]{64}/)
  expect(diag).toContain('Zip (lector nativo):\nNo se encontró ninguna marca de fin de zip')
  expect(diag).toMatch(/Error: .*Couldn't unzip.*causa/)
  expect(errores).toEqual([])
})

test('archivo sobrescrito sin acortar: lee la versión nueva y avisa de los restos', async ({ page }) => {
  const errores = await prepararPagina(page, false)
  await page.goto('/')
  const filas = (n: number): Valor[][] => Array.from({ length: n }, (_, i) => ['05/03/2026', 1200, 'KO', 400 + i, 10, 0, 'Compra', ''])
  const cat: Valor[][] = [TITULOS_CAT, ['KO', 'Coca-Cola', '5:1', 'Consumo', 'EE.UU.']]
  const viejo = planillaDe([TITULOS_MOV, ...filas(300)], cat)
  const nuevo = planillaDe([TITULOS_MOV, ...filas(200)], cat)
  const mezcla = viejo.slice()
  mezcla.set(nuevo, 0)
  await elegir(page, false, { name: 'editado.xlsx', buffer: Buffer.from(mezcla) })
  await expect(page.locator('#importar-mensaje')).toContainText('Leído con el lector de respaldo: 200 movimientos, 1 papeles en el catálogo.')
  await expect(page.locator('#importar-mensaje')).toContainText(`El archivo tiene ${(viejo.length - nuevo.length).toLocaleString('es-AR')} bytes de más al final`)
  // Aviso naranja; el diagnóstico, en Ajustes › Diagnóstico.
  await expect(page.locator('#importar-mensaje')).toHaveClass(/aviso/)
  await page.click('[data-pag="importar"] [data-atras]')
  await expect(page.locator('#fila-diagnostico')).toHaveText('De la última lectura')
  await page.click('[data-pag="ajustes"] [data-ir="diagnostico"]')
  await expect(page.locator('#diagnostico-texto')).toBeVisible()
  const diag = await page.locator('#diagnostico-texto').innerText()
  expect(diag).toContain('Marcas de fin de zip: 2')
  expect(diag).toContain('← primera que falla')
  expect(diag).not.toContain('Coca')
  expect(errores).toEqual([])
})
