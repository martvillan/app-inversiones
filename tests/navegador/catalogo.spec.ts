// Catálogo, Sectores y Relleno editables (etapa 4), sobre la carpeta simulada
// con los datos inventados del prototipo importados. Todo con datos inventados.
import { expect, test, type Page } from '@playwright/test'
import { abrirAjustes, captura, preparar } from './ayudantes'
import { importarPrototipo, leerCarpeta, simularCarpeta } from './ayudantes-carpeta'

const archivo = async (page: Page, n: string) => (await leerCarpeta(page))[n]?.texto
const copias = async (page: Page, n: string) => Object.keys(await leerCarpeta(page)).filter((k) => k.startsWith(`respaldo/${n}-`)).length
const toast = (page: Page) => page.locator('#aviso-flotante')

async function preparada(page: Page) {
  const r = await preparar(page)
  await simularCarpeta(page)
  const dialogos: string[] = []
  page.on('dialog', (d) => (dialogos.push(d.message()), d.accept()))
  await importarPrototipo(page)
  await page.click('#sheet [data-cerrar]:visible')
  return { ...r, dialogos }
}

test.beforeEach(async ({}, info) => {
  test.skip(info.project.name !== 'escritorio', 'la carpeta se prueba en escritorio (OPFS)')
})

test('catálogo: buscar, agregar (país en español, sector existente), editar y borrar: catalogo.csv vuelve a como estaba', async ({ page }) => {
  const { errores, dialogos } = await preparada(page)
  const antes = await archivo(page, 'catalogo.csv')
  await abrirAjustes(page, 'catalogo')
  const total = await page.locator('#cat-lista [data-papel]').count()
  await expect(page.locator('#cat-cuenta')).toHaveText(`${total} papeles`)
  await captura(page, '34-catalogo', false)
  await page.fill('#cat-buscar', 'coca')
  await expect(page.locator('#cat-lista [data-papel]')).toHaveCount(1)
  await expect(page.locator('#cat-cuenta')).toHaveText(`1 de ${total} papeles`)

  // KO tiene movimientos: el ticker no se cambia y no se puede borrar.
  await page.click('#cat-lista [data-papel="KO"]')
  await expect(page.locator('#papel-ticker')).toHaveJSProperty('readOnly', true)
  await expect(page.locator('#papel-ticker-nota')).toBeVisible()
  await expect(page.locator('#papel-borrar')).toBeDisabled()
  await page.click('#hoja-dinamica [data-atras]')

  // Agregar: sector con otra escritura y país en español.
  await page.click('#btn-cat-agregar')
  await page.fill('#papel-ticker', 'zzprueba')
  await expect(page.locator('#papel-ticker')).toHaveValue('ZZPRUEBA')
  await page.fill('#papel-empresa', 'Papel de prueba')
  await page.fill('#papel-sector', 'CONSU')
  await expect(page.locator('#papel-sector-sug button').first()).toContainText('Consumo')
  await page.locator('#papel-sector-sug button').first().click()
  await expect(page.locator('#papel-sector')).toHaveValue('Consumo')
  await page.fill('#papel-pais', 'alema')
  await expect(page.locator('#papel-pais-sug button').first()).toContainText('GermanyAlemania')
  await page.locator('#papel-pais-sug button').first().click()
  await expect(page.locator('#papel-pais')).toHaveValue('Germany')
  await page.fill('#papel-ratio', '0')
  await page.click('#papel-guardar')
  await expect(page.locator('#papel-mensaje')).toHaveText('Revisá los campos marcados.')
  await expect(page.locator('[data-m="papel-ratio"]')).toHaveText('Tiene que ser mayor que cero.')
  await page.fill('#papel-ratio', '4:1')
  await expect(page.locator('#papel-mensaje')).toHaveText('')
  await captura(page, '30-papel-nuevo', false)
  await page.click('#papel-guardar')
  await expect(toast(page)).toContainText('Agregado al catálogo: ZZPRUEBA · Papel de prueba · Consumo · Germany · 4:1. Verificado.')
  expect(await archivo(page, 'catalogo.csv')).toBe(antes!.replace(/fin;(\d+)\r\n$/, (_, n) => `ZZPRUEBA;Papel de prueba;Consumo;Germany;4\r\nfin;${Number(n) + 1}\r\n`))

  // Editar: sin movimientos, el ticker sí se cambia; un país que no existe es error.
  await page.fill('#cat-buscar', 'prueba')
  await page.click('#cat-lista [data-papel="ZZPRUEBA"]')
  await expect(page.locator('#papel-pais')).toHaveValue('Germany')
  await page.fill('#papel-pais', 'Narnia')
  await expect(page.locator('[data-m="papel-pais"]')).toHaveText('«Narnia» no es un país de la lista.')
  await page.fill('#papel-pais', 'EE.UU.')
  await page.fill('#papel-ticker', 'ZZPRUEBA2')
  await page.click('#papel-guardar')
  await expect(toast(page)).toContainText('Guardado el cambio: ZZPRUEBA2 · Papel de prueba · Consumo · United States · 4:1. Verificado.')
  expect(await archivo(page, 'catalogo.csv')).toContain('\r\nZZPRUEBA2;Papel de prueba;Consumo;United States;4\r\nfin;')

  // Borrar, con confirmación: vuelve exactamente a como estaba.
  await page.fill('#cat-buscar', 'prueba')
  await page.click('#cat-lista [data-papel="ZZPRUEBA2"]')
  await page.click('#papel-borrar')
  expect(dialogos.at(-1)).toBe('¿Borrar ZZPRUEBA2 del catálogo?\n\nPapel de prueba · Consumo · United States · 4:1\n\nAntes se guarda una copia de catalogo.csv en respaldo/.')
  await expect(toast(page)).toContainText('Borrado del catálogo: ZZPRUEBA2. Verificado.')
  expect(await archivo(page, 'catalogo.csv')).toBe(antes)
  expect(await copias(page, 'catalogo')).toBe(3)
  expect(errores).toEqual([])
})

test('desde la carga: «Agregar papel» con un ticker que no está y vuelve a la carga con el papel elegido', async ({ page }) => {
  const { errores } = await preparada(page)
  const antes = await archivo(page, 'catalogo.csv')
  await page.click('#btn-cargar')
  await page.fill('#carga-ticker', 'zznuevo')
  await expect(page.locator('#carga-sug')).toContainText('No está en el catálogo.')
  await page.click('#carga-agregar-papel')
  await expect(page.locator('#papel-ticker')).toHaveValue('ZZNUEVO')
  await page.fill('#papel-empresa', 'Nuevo de prueba')
  await page.fill('#papel-sector', 'Consumo')
  await page.fill('#papel-pais', 'Estados Unidos')
  await page.fill('#papel-ratio', '2')
  await page.click('#papel-guardar')
  await expect(toast(page)).toContainText('Agregado al catálogo: ZZNUEVO')
  // De vuelta en la carga, con el papel elegido.
  await expect(page.locator('#carga-ticker')).toHaveValue('ZZNUEVO')
  await expect(page.locator('#carga-info')).toContainText('Nuevo de prueba · ratio 2:1 · tenés 0 CEDEARs')
  await page.click('#sheet [data-cerrar]:visible')
  // Se borra para dejarlo como estaba.
  await abrirAjustes(page, 'catalogo')
  await page.fill('#cat-buscar', 'zznuevo')
  await page.click('#cat-lista [data-papel="ZZNUEVO"]')
  await page.click('#papel-borrar')
  await expect(toast(page)).toContainText('Borrado del catálogo: ZZNUEVO')
  expect(await archivo(page, 'catalogo.csv')).toBe(antes)
  expect(errores).toEqual([])
})

test('pegar varios: vista previa con error o aviso por fila; se agregan solo las filas sin error', async ({ page }) => {
  const { errores } = await preparada(page)
  const antes = await archivo(page, 'catalogo.csv')
  await abrirAjustes(page, 'catalogo')
  await page.click('#btn-cat-pegar')
  await page.fill(
    '#pegar-texto',
    ['ZZA\tPrueba A\tconsumo\tReino Unido\t3', 'ZZB;Prueba B;Salud de prueba;USA;10:1', 'KO\tOtra\tConsumo\tUnited States\t5', 'ZZC\tPrueba C\tConsumo\tNarnia\t1'].join('\n'),
  )
  await expect(page.locator('#pegar-vista > .cap')).toHaveText('2 para agregar, 2 con error (no se agregan).')
  await expect(page.locator('#pegar-vista [data-linea="2"] .msg.w')).toHaveText('Sector nuevo: Salud de prueba.')
  await expect(page.locator('#pegar-vista [data-linea="3"] .msg.e')).toHaveText('KO ya está en el catálogo.')
  await expect(page.locator('#pegar-vista [data-linea="4"] .msg.e')).toHaveText('País no reconocido: «Narnia».')
  await captura(page, '31-pegar', false)
  await page.click('#pegar-guardar')
  await expect(toast(page)).toContainText('Agregados al catálogo: ZZA, ZZB. Verificado.')
  expect(await archivo(page, 'catalogo.csv')).toBe(
    antes!.replace(/fin;(\d+)\r\n$/, (_, n) => `ZZA;Prueba A;Consumo;United Kingdom;3\r\nZZB;Prueba B;Salud de prueba;United States;10\r\nfin;${Number(n) + 2}\r\n`),
  )
  expect(errores).toEqual([])
})

test('sectores: renombrar y unir, con confirmación y copia de respaldo', async ({ page }) => {
  const { errores, dialogos } = await preparada(page)
  const antes = (await archivo(page, 'catalogo.csv'))!
  const conOtro = antes.split('\r\n').filter((l) => l.split(';')[2] === 'Otro').length
  expect(conOtro).toBe(3)
  await abrirAjustes(page, 'sectores')
  await expect(page.locator('#sectores-lista [data-sector="Otro"]')).toContainText('3 papeles')
  await page.click('#sectores-lista [data-sector="Otro"]')
  await page.fill('#sector-nombre', 'Otros de prueba')
  await expect(page.locator('#sector-guardar')).toHaveText('Renombrar')
  await page.click('#sector-guardar')
  expect(dialogos.at(-1)).toBe('¿Renombrar «Otro» a «Otros de prueba»?\n\nCambia 3 papeles.\n\nAntes se guarda una copia de catalogo.csv en respaldo/.')
  await expect(toast(page)).toContainText('Renombrado: «Otro» a «Otros de prueba» (3 papeles). Verificado.')
  expect(await archivo(page, 'catalogo.csv')).toBe(antes.replace(/;Otro;/g, ';Otros de prueba;'))
  // Unir: con el nombre de otro sector (mayúsculas y tildes no cuentan).
  await page.click('#sectores-lista [data-sector="Otros de prueba"]')
  await page.fill('#sector-nombre', 'CONSUMO')
  await expect(page.locator('#sector-nota')).toContainText('Ya existe «Consumo»')
  await expect(page.locator('#sector-guardar')).toHaveText('Unir')
  await page.click('#sector-guardar')
  expect(dialogos.at(-1)).toContain('¿Unir «Otros de prueba» con «Consumo»?')
  await expect(toast(page)).toContainText('Unidos: «Otros de prueba» en «Consumo» (3 papeles). Verificado.')
  await expect(page.locator('#sectores-lista [data-sector="Otros de prueba"]')).toHaveCount(0)
  expect(await archivo(page, 'catalogo.csv')).toBe(antes.replace(/;Otro;/g, ';Consumo;'))
  expect(await copias(page, 'catalogo')).toBe(2)
  expect(errores).toEqual([])
})

test('relleno: agregar uno o varios y quitar', async ({ page }) => {
  const { errores, dialogos } = await preparada(page)
  const antes = (await archivo(page, 'relleno.csv'))!
  const n = antes.split('\r\n').filter(Boolean).length - 2
  await abrirAjustes(page, 'relleno')
  await expect(page.locator('#relleno-chips [data-quitar]')).toHaveCount(n)
  await page.fill('#relleno-texto', 'zzq1, zzq2;VIST mal! ko')
  await expect(page.locator('#relleno-vista .msg.i')).toHaveText('Para agregar: ZZQ1, ZZQ2, VIST.')
  await expect(page.locator('#relleno-vista .msg.e')).toHaveText('Ticker no válido: «MAL!».')
  await expect(page.locator('#relleno-vista .msg.w')).toHaveText(['VIST es un papel de tu cartera: no se usa como relleno mientras tengas movimientos.', 'KO ya está en el relleno.'])
  await page.fill('#relleno-texto', 'zzq1 zzq2')
  await page.click('#relleno-agregar')
  await expect(page.locator('#relleno-mensaje')).toHaveText('Agregados al relleno: ZZQ1, ZZQ2. Verificado.')
  await expect(page.locator('#relleno-chips [data-quitar]')).toHaveCount(n + 2)
  expect(await archivo(page, 'relleno.csv')).toBe(antes.replace(/fin;\d+\r\n$/, `ZZQ1\r\nZZQ2\r\nfin;${n + 2}\r\n`))
  await page.click('#relleno-chips [data-quitar="ZZQ1"]')
  expect(dialogos.at(-1)).toBe('¿Quitar ZZQ1 del relleno?\n\nAntes se guarda una copia de relleno.csv en respaldo/.')
  await expect(page.locator('#relleno-mensaje')).toHaveText('Quitado del relleno: ZZQ1. Verificado.')
  await page.click('#relleno-chips [data-quitar="ZZQ2"]')
  await expect(page.locator('#relleno-mensaje')).toHaveText('Quitado del relleno: ZZQ2. Verificado.')
  expect(await archivo(page, 'relleno.csv')).toBe(antes)
  expect(await copias(page, 'relleno')).toBe(3)
  expect(errores).toEqual([])
})

test.describe('teclado del teléfono', () => {
  test.use({ hasTouch: true, viewport: { width: 400, height: 780 } })
  test('al escribir en un campo con sugerencias, la ventana sube y la lista se ve entera sobre el teclado', async ({ page }) => {
    const { errores } = await preparada(page)
    await page.click('#btn-cargar')
    // Al abrirse, la ventana pone el foco en «Cerrar»; después se toca el campo.
    await expect(page.locator('#hoja-dinamica .x').first()).toBeFocused()
    await page.locator('#carga-ticker').focus()
    // El teclado: el navegador achica la ventana (interactive-widget=resizes-content).
    await page.setViewportSize({ width: 400, height: 430 })
    await page.fill('#carga-ticker', 'a')
    await expect(page.locator('#sheet')).toHaveClass(/teclado/)
    await expect(page.locator('#carga-sug button').first()).toBeVisible()
    const medir = () =>
      page.evaluate(() => {
        const caja = (id: string) => document.getElementById(id)!.getBoundingClientRect()
        const sheet = caja('sheet').top
        const campo = (document.getElementById('carga-ticker')!.closest('.f') as HTMLElement).getBoundingClientRect().top
        // Ventana arriba de todo, el campo arriba de la ventana y la lista entera sobre el teclado.
        const r = [sheet <= 1, campo - sheet < 30, caja('carga-sug').bottom <= window.visualViewport!.height]
        return r.includes(false) ? [false, JSON.stringify({ sheet, campo, sug: caja('carga-sug').bottom, vv: window.visualViewport!.height, alto: caja('sheet').height, cls: document.getElementById('sheet')!.className, st: document.getElementById('sheet')!.scrollTop, sh: document.getElementById('sheet')!.scrollHeight, act: document.activeElement?.id })] : [true]
      })
    await expect.poll(medir).toEqual([true])
    await captura(page, '32-teclado', false)
    expect(errores).toEqual([])
  })
})
