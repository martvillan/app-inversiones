// Navegador sin escritura (sin showDirectoryPicker, como Firefox): la app
// no se rompe y es solo para mirar. Corre en escritorio y en Android. Datos inventados.
import { expect, test } from '@playwright/test'
import { abrirAjustes, archivosDe, captura, preparar, sinEscritura } from './ayudantes'
import { valor } from './ayudantes-carpeta'
import { planillaPrototipo } from './simulacion'

test('navegador sin escritura: solo para mirar, sin «Cargar», sin editar y sin errores; muestra la última copia guardada', async ({ page }) => {
  const { errores } = await preparar(page)
  const archivos = await archivosDe(planillaPrototipo())
  await sinEscritura(page)
  await page.goto('/')
  // Inicio: solo «Elegir archivos de datos» (ni carpeta ni importar).
  await expect(page.locator('#btn-archivos-inicio')).toBeVisible()
  await expect(page.locator('#btn-carpeta-inicio')).toBeHidden()
  await expect(page.locator('#btn-importar-inicio')).toBeHidden()
  await expect(page.locator('#franja-mirar')).toHaveText('Este navegador es solo para mirar: muestra la última copia guardada y no permite cargar ni editar.')
  const [selector] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-archivos-inicio')])
  await selector.setFiles([...archivos, { name: 'notas.txt', mimeType: 'text/plain', buffer: Buffer.from('otra cosa') }])
  await expect(page.locator('#v-cartera')).toBeVisible()
  const v = await valor(page)
  await expect(page.locator('#btn-cargar')).toBeHidden()
  await expect(page.locator('#franja-mirar')).toBeVisible()
  await captura(page, 'solo-mirar')

  // Ajustes: sin importar ni editar; Exportar sí (solo descarga).
  await abrirAjustes(page)
  await expect(page.locator('#fila-carpeta')).toHaveText(/^Solo para mirar · leídos \d\d\/\d\d\/\d{4} \d\d:\d\d$/)
  await expect(page.locator('#ir-importar')).toBeHidden()
  await expect(page.locator('#ir-respaldo')).toBeHidden()
  await expect(page.locator('#btn-exportar')).toBeEnabled()
  await expect(page.locator('#input-comision')).toBeDisabled()
  await page.click('[data-pag="ajustes"] [data-ir="carpeta"]')
  await expect(page.locator('#carpeta-aviso-navegador')).toBeVisible()
  await expect(page.locator('#carpeta-archivos .row')).toHaveCount(4)
  await expect(page.locator('#btn-elegir-carpeta')).toBeHidden()
  await expect(page.locator('#btn-archivos-carpeta')).toHaveText('Elegir los archivos de nuevo')
  await captura(page, 'solo-mirar-carpeta', false)
  await page.click('[data-pag="carpeta"] [data-atras]')
  await page.click('[data-pag="ajustes"] [data-ir="movimientos"]')
  await expect(page.locator('#movs-planilla')).toBeVisible()
  await expect(page.locator('#movs-app')).toBeHidden()
  await page.click('[data-pag="movimientos"] [data-atras]')
  await page.click('[data-pag="ajustes"] [data-ir="catalogo"]')
  await expect(page.locator('#cat-planilla')).toBeVisible()
  await expect(page.locator('#cat-app')).toBeHidden()
  await page.click('#sheet [data-cerrar]:visible')
  // El detalle del papel no ofrece editar nada.
  await page.locator('#lista-papeles .card').first().click()
  await expect(page.locator('#hoja-dinamica')).toContainText('Contra SPY')
  await expect(page.locator('#hoja-dinamica button', { hasText: /Editar|Cargar|Split/ })).toHaveCount(0)
  await page.click('#sheet [data-cerrar]:visible')

  // Al reabrir: la última copia guardada, con el aviso.
  await page.reload()
  await expect(page.locator('#v-cartera')).toBeVisible()
  expect(await valor(page)).toBe(v)
  await expect(page.locator('#franja-mirar')).toBeVisible()
  await expect(page.locator('#btn-cargar')).toBeHidden()
  await abrirAjustes(page, 'carpeta')
  await expect(page.locator('#carpeta-info')).toContainText('Mostrando la copia guardada de la última lectura.')
  expect(errores).toEqual([])
})
