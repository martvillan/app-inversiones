// Carpeta de datos de la app: importar desde el Excel, guardado seguro,
// respaldo, permiso y línea de control. La carpeta elegida se simula con una
// carpeta real del almacenamiento privado del navegador (OPFS), con otros
// archivos que la app no debe tocar. Todo con datos inventados.
import { expect, test, type Page } from '@playwright/test'
import { planillaDe, TITULOS_CAT, TITULOS_MOV, type Valor } from '../generar'
import { abrirAjustes, captura, cargarPlanilla, preparar } from './ayudantes'
import { P } from './simulacion'

const ARCHIVOS = ['ajustes.csv', 'catalogo.csv', 'movimientos.csv', 'relleno.csv']
const AJENOS: Record<string, string> = { 'cartera.xlsx': 'planilla inventada', 'notas.txt': 'otra cosa' }

/** showDirectoryPicker devuelve la carpeta «datos» de OPFS (con archivos ajenos). */
async function simularCarpeta(page: Page) {
  await page.addInitScript((ajenos) => {
    ;(window as unknown as Record<string, unknown>).showDirectoryPicker = async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('datos', { create: true })
      for (const [n, t] of Object.entries(ajenos)) {
        try {
          await dir.getFileHandle(n)
        } catch {
          const w = await (await dir.getFileHandle(n, { create: true })).createWritable()
          await w.write(t)
          await w.close()
        }
      }
      return dir
    }
  }, AJENOS)
}

/** Texto (y fecha) de cada archivo de la carpeta, con los de respaldo/. */
const leerCarpeta = (page: Page) =>
  page.evaluate(async () => {
    const r: Record<string, { texto: string; mod: number }> = {}
    const recorrer = async (d: FileSystemDirectoryHandle, pre: string) => {
      for await (const [n, h] of d.entries()) {
        if (h.kind === 'directory') await recorrer(h as FileSystemDirectoryHandle, `${pre}${n}/`)
        else {
          const f = await (h as FileSystemFileHandle).getFile()
          // Con el BOM, tal como está en el archivo (f.text() lo saca).
          r[pre + n] = { texto: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await f.arrayBuffer()), mod: f.lastModified }
        }
      }
    }
    await recorrer(await (await navigator.storage.getDirectory()).getDirectoryHandle('datos'), '')
    return r
  })

/** Escribe un archivo en la carpeta «por fuera» de la app (como Syncthing u otra app). */
const escribirAfuera = (page: Page, nombre: string, texto: string) =>
  page.evaluate(
    async ([n, t]) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('datos')
      const w = await (await dir.getFileHandle(n, { create: true })).createWritable()
      await w.write(t)
      await w.close()
    },
    [nombre, texto],
  )

const valor = async (page: Page) => {
  await expect(page.locator('#t-valor')).toHaveText(/^u\$s [\d.]+,\d\d$/)
  return page.locator('#t-valor').innerText()
}
const resultado = (page: Page) => page.locator('#t-resultado').innerText()
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Otra planilla, más chica (dos papeles), para reimportar. */
function planillaChica(): Uint8Array {
  const mov: Valor[][] = [[...TITULOS_MOV], ['05/03/2025', 1200, 'KO', 20000, 5, 120, 'Compra', ''], ['10/04/2025', 1250, 'MSFT', 30000, 2, 90, 'Compra', '']]
  const cat: Valor[][] = [[...TITULOS_CAT], ['KO', 'Coca-Cola', '5:1', 'Consumo', 'United States'], ['MSFT', 'Microsoft', '30:1', 'Tecnología', 'United States']]
  return planillaDe(mov, cat)
}

async function elegirOtroExcel(page: Page, bytes: Uint8Array, nombre = 'otra.xlsx') {
  const [selector] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-importar-elegir')])
  await selector.setFiles({ name: nombre, mimeType: XLSX, buffer: Buffer.from(bytes) })
  await expect(page.locator('#importar-mensaje')).toHaveText(/^Leído: /)
}

/** Carga la planilla del prototipo e importa a la carpeta (vacía). */
async function importarPrototipo(page: Page) {
  await cargarPlanilla(page)
  await abrirAjustes(page, 'importar')
  await page.click('#btn-importar')
  await expect(page.locator('#importar-mensaje')).toContainText('Importado y verificado: ')
}

test.beforeEach(async ({}, info) => {
  test.skip(info.project.name !== 'escritorio', 'la carpeta se prueba en escritorio (OPFS)')
})

test('importar el Excel: mismos totales, archivos con línea de control, otros archivos intactos; al reabrir, un solo toque para el permiso', async ({ page }) => {
  const { errores } = await preparar(page)
  await simularCarpeta(page)
  const dialogos: string[] = []
  page.on('dialog', (d) => (dialogos.push(d.message()), d.accept()))
  await cargarPlanilla(page)
  const antes = { valor: await valor(page), resultado: await resultado(page) }

  // Ajustes › Importar desde Excel: propone la planilla leída, con el resumen.
  await abrirAjustes(page)
  await expect(page.locator('#fila-carpeta')).toHaveText('Sin elegir: la app usa la planilla de Excel')
  await expect(page.locator('#ir-planilla')).toBeVisible()
  await page.click('[data-pag="ajustes"] [data-ir="importar"]')
  const usados = P.MOV.length
  await expect(page.locator('#importar-movimientos')).toHaveText(String(usados))
  await expect(page.locator('#importar-descartados')).toHaveText('0')
  await expect(page.locator('#importar-resumen')).toContainText('Comisión para cargas nuevas0,8%')
  await expect(page.locator('#importar-resumen')).toContainText('Al tocar Importar vas a elegir la carpeta de datos')
  await captura(page, '14-importar', false)
  await page.click('#btn-importar')
  await expect(page.locator('#importar-mensaje')).toContainText(`Importado y verificado: ${usados} movimientos (los mismos que usa el Excel, en el mismo orden)`)
  expect(dialogos).toEqual([]) // carpeta sin datos: no pide confirmar

  // Mismos totales.
  await page.click('#sheet [data-cerrar]:visible')
  expect(await valor(page)).toBe(antes.valor)
  expect(await resultado(page)).toBe(antes.resultado)

  // Archivos: BOM, encabezado, línea de control; ajenos intactos; sin copias (no había nada antes).
  const c = await leerCarpeta(page)
  expect(Object.keys(c).sort()).toEqual([...ARCHIVOS, ...Object.keys(AJENOS)].sort())
  for (const [n, t] of Object.entries(AJENOS)) expect(c[n].texto).toBe(t)
  const mov = c['movimientos.csv'].texto
  expect(mov.startsWith('\uFEFFid;fecha;operacion;ticker;cantidad;precio_ars;comision_ars;ccl;dividendo_usd;ratio_nuevo\r\n')).toBe(true)
  expect(mov.endsWith(`\r\nfin;${usados}\r\n`)).toBe(true)
  expect(c['ajustes.csv'].texto).toBe('\uFEFFclave;valor\r\ncomision_pct;0,8\r\nfin;1\r\n')

  // Ajustes: ahora la fuente es la carpeta.
  await abrirAjustes(page)
  await expect(page.locator('#fila-carpeta')).toHaveText(/^datos · leída \d\d\/\d\d\/\d{4} \d\d:\d\d$/)
  await expect(page.locator('#ir-planilla')).toBeHidden()
  await expect(page.locator('#ir-respaldo')).toBeVisible()
  await page.click('[data-pag="ajustes"] [data-ir="carpeta"]')
  await expect(page.locator('#carpeta-archivos .row')).toHaveCount(4)
  await expect(page.locator('[data-archivo="movimientos.csv"]')).toContainText(`${usados} filas · modificado`)
  await captura(page, '15-carpeta', false)

  // Al reabrir, el navegador pide confirmar (como Vivaldi): un solo pedido, para la carpeta.
  await page.addInitScript(() => {
    const P = FileSystemHandle.prototype as unknown as Record<string, unknown>
    const w = window as unknown as { pedidos: string[] }
    w.pedidos = []
    let concedido = false
    P.queryPermission = async () => (concedido ? 'granted' : 'prompt')
    P.requestPermission = async function (this: FileSystemHandle) {
      w.pedidos.push(`${this.kind}:${this.name}`)
      concedido = true
      return 'granted'
    }
  })
  await page.reload()
  await expect(page.locator('#franja-permiso-texto')).toHaveText('El navegador pide confirmar el acceso a la carpeta "datos".')
  // Mientras tanto, la copia guardada de la última lectura.
  await expect(page.locator('#t-valor')).toHaveText(antes.valor)
  await page.click('#btn-permitir')
  await expect(page.locator('#franja-permiso')).toBeHidden()
  expect(await page.evaluate(() => (window as unknown as { pedidos: string[] }).pedidos)).toEqual(['directory:datos'])
  await abrirAjustes(page, 'carpeta')
  await expect(page.locator('#carpeta-mensaje')).toHaveText(`Leído correctamente (${usados} movimientos, ${Object.keys(P.CAT).length + 3} papeles en el catálogo).`)
  expect(await valor(page)).toBe(antes.valor)
  expect(errores).toEqual([])
})

test('reimportar guarda copias en respaldo/, se puede restaurar y quedan las últimas 10 de cada archivo', async ({ page }) => {
  const { errores } = await preparar(page)
  await simularCarpeta(page)
  const dialogos: string[] = []
  page.on('dialog', (d) => (dialogos.push(d.message()), d.accept()))
  await importarPrototipo(page)
  const valorA = await valor(page)
  const movA = (await leerCarpeta(page))['movimientos.csv'].texto

  // Otro Excel: pide confirmar y hace una copia de cada archivo antes de reemplazarlo.
  await elegirOtroExcel(page, planillaChica())
  await expect(page.locator('#importar-movimientos')).toHaveText('2')
  await expect(page.locator('#importar-resumen')).toContainText('Reemplaza los datos de la app en la carpeta "datos"')
  await page.click('#btn-importar')
  await expect(page.locator('#importar-mensaje')).toContainText('Importado y verificado: 2 movimientos')
  await expect(page.locator('#importar-mensaje')).toContainText('Antes se guardó una copia de cada archivo en respaldo/.')
  expect(dialogos).toEqual([expect.stringMatching(/^La carpeta "datos" ya tiene datos de la app \(movimientos\.csv, catalogo\.csv, relleno\.csv, ajustes\.csv\)\. Se reemplazan/)])
  await page.click('#sheet [data-cerrar]:visible')
  expect(await valor(page)).not.toBe(valorA)
  let c = await leerCarpeta(page)
  const copias = Object.keys(c).filter((n) => n.startsWith('respaldo/'))
  expect(copias.map((n) => n.replace(/-\d{8}-\d{6}\.csv$/, '')).sort()).toEqual(['respaldo/ajustes', 'respaldo/catalogo', 'respaldo/movimientos', 'respaldo/relleno'])
  expect(c[copias.find((n) => n.includes('movimientos'))!].texto).toBe(movA)

  // Respaldo: restaurar catálogo y movimientos vuelve a los datos de antes.
  await abrirAjustes(page, 'respaldo')
  await expect(page.locator('#respaldo-lista .row')).toHaveCount(4)
  await captura(page, '16-respaldo', false)
  for (const n of ['catalogo', 'movimientos']) {
    await page.locator('#respaldo-lista .row', { hasText: `${n}.csv` }).first().locator('[data-restaurar]').click()
    await expect(page.locator('#respaldo-mensaje')).toContainText(`Se restauró ${n}.csv`)
  }
  expect(dialogos.at(-1)).toMatch(/^¿Volver a la copia de movimientos\.csv del /)
  await page.click('#sheet [data-cerrar]:visible')
  await expect(page.locator('#t-valor')).toHaveText(valorA)
  expect((await leerCarpeta(page))['movimientos.csv'].texto).toBe(movA)

  // Muchas importaciones: quedan las últimas 10 copias de cada archivo.
  await abrirAjustes(page, 'importar')
  for (let i = 0; i < 11; i++) {
    await page.click('#btn-importar')
    await expect(page.locator('#importar-mensaje')).toContainText('Importado y verificado')
    await page.evaluate(() => (document.getElementById('importar-mensaje')!.textContent = ''))
  }
  c = await leerCarpeta(page)
  for (const n of ['movimientos', 'catalogo', 'relleno', 'ajustes']) expect(Object.keys(c).filter((k) => k.startsWith(`respaldo/${n}-`)).length).toBe(10)
  for (const [n, t] of Object.entries(AJENOS)) expect(c[n].texto).toBe(t)
  expect(errores).toEqual([])
})

test('si la verificación falla, vuelve a la versión anterior y avisa con el error exacto', async ({ page }) => {
  const { errores } = await preparar(page)
  await simularCarpeta(page)
  page.on('dialog', (d) => d.accept())
  await importarPrototipo(page)
  const antes = await leerCarpeta(page)
  const valorA = await valor(page)
  // Un navegador que, al escribir, deja lo que había (no acorta el archivo).
  await page.evaluate(() => {
    const original = FileSystemFileHandle.prototype.createWritable
    FileSystemFileHandle.prototype.createWritable = function () {
      return original.call(this, { keepExistingData: true })
    }
  })
  await elegirOtroExcel(page, planillaChica())
  await page.click('#btn-importar')
  await expect(page.locator('#importar-mensaje')).toHaveText(
    /^No se importó: La verificación de catalogo\.csv falló: se escribieron \d+ bytes y se leyeron \d+ \(quedaron restos de la versión anterior\)\. Se volvió a la versión anterior \(copia en respaldo\/catalogo-\d{8}-\d{6}\.csv\)\.$/,
  )
  const despues = await leerCarpeta(page)
  for (const n of ARCHIVOS) expect([n, despues[n].texto]).toEqual([n, antes[n].texto])
  await page.click('#sheet [data-cerrar]:visible')
  expect(await valor(page)).toBe(valorA)
  expect(errores).toEqual([])
})

test('un archivo que cambió en la carpeta desde la última lectura no se pisa: se carga la versión nueva y avisa', async ({ page }) => {
  const { errores } = await preparar(page)
  await simularCarpeta(page)
  page.on('dialog', (d) => d.accept())
  await importarPrototipo(page)
  // Llega una versión nueva por Syncthing (la misma, con un movimiento menos al final).
  const c = await leerCarpeta(page)
  const lineas = c['movimientos.csv'].texto.split('\r\n')
  const n = lineas.length - 3 // sin la última fila, «fin» y la línea vacía final
  const nuevo = [...lineas.slice(0, -3), `fin;${n - 1}`, ''].join('\r\n')
  await escribirAfuera(page, 'movimientos.csv', nuevo)
  await elegirOtroExcel(page, planillaChica())
  await page.click('#btn-importar')
  await expect(page.locator('#importar-mensaje')).toHaveText(
    'No se importó: movimientos.csv cambió en otro lado desde la última lectura: no se escribió nada. Se cargó la versión de la carpeta: revisala y volvé a intentar.',
  )
  // Nada escrito: ni siquiera los otros archivos; y se muestra la versión nueva.
  const d = await leerCarpeta(page)
  for (const a of ARCHIVOS) expect([a, d[a].texto]).toEqual([a, a === 'movimientos.csv' ? nuevo : c[a].texto])
  expect(Object.keys(d).some((k) => k.startsWith('respaldo/'))).toBe(false)
  await page.click('[data-pag="importar"] [data-atras]')
  await expect(page.locator('#fila-movimientos')).toHaveText(`${P.MOV.length - 1} usados`)
  expect(errores).toEqual([])
})

test('restos después de la línea de control: avisa, los ignora, no escribe sin confirmar y ofrece restaurar o guardar lo leído', async ({ page }) => {
  const { errores } = await preparar(page)
  await simularCarpeta(page)
  const dialogos: string[] = []
  let aceptar = false
  page.on('dialog', (d) => (dialogos.push(d.message()), aceptar ? d.accept() : d.dismiss()))
  await importarPrototipo(page)
  // Otra app guardó una versión más corta encima de la vieja sin acortar el archivo.
  const viejo = (await leerCarpeta(page))['movimientos.csv'].texto
  const lineas = viejo.split('\r\n')
  const corto = [...lineas.slice(0, -5), `fin;${lineas.length - 6}`, ''].join('\r\n')
  const mezcla = corto + viejo.slice(corto.length)
  await escribirAfuera(page, 'movimientos.csv', mezcla)
  await page.reload()
  await expect(page.locator('#franja-errores-texto')).toHaveText(/^Revisá movimientos\.csv: hay \d+ líneas después de la línea de control \(restos de una versión anterior, por ejemplo\): se ignoran\.$/)
  await expect(page.locator('#punto-ajustes')).toBeVisible()
  await page.click('#btn-ver-errores')
  await expect(page.locator('[data-pag="carpeta"]')).toBeVisible()
  const fila = page.locator('[data-archivo="movimientos.csv"]')
  await expect(fila).toContainText('después de la línea de control')
  await expect(fila.locator('[data-ir="respaldo"]')).toHaveText('Restaurar una copia')
  await captura(page, '17-restos', false)
  // Se usan solo las filas antes de «fin».
  await page.click('[data-pag="carpeta"] [data-atras]')
  await expect(page.locator('#fila-movimientos')).toHaveText(`${P.MOV.length - 3} usados`)
  await expect(page.locator('#punto-carpeta')).toBeVisible()

  // Importar encima pide confirmar, nombrando el problema; sin confirmar, no escribe nada.
  await page.click('[data-pag="ajustes"] [data-ir="importar"]')
  await expect(page.locator('#btn-importar')).toBeEnabled()
  await page.click('#btn-importar')
  await expect.poll(() => dialogos.length).toBe(1)
  expect(dialogos[0]).toContain('Atención: movimientos.csv (hay ')
  await expect(page.locator('#btn-importar')).toBeEnabled()
  expect((await leerCarpeta(page))['movimientos.csv'].texto).toBe(mezcla)

  // «Guardar lo leído»: con confirmación, reescribe sin los restos (y guarda una copia antes).
  await page.click('[data-pag="importar"] [data-atras]')
  await page.click('[data-pag="ajustes"] [data-ir="carpeta"]')
  await page.click('[data-reescribir="movimientos.csv"]')
  expect(dialogos[1]).toContain('Se vuelve a escribir con lo que se leyó')
  expect((await leerCarpeta(page))['movimientos.csv'].texto).toBe(mezcla)
  aceptar = true
  await page.click('[data-reescribir="movimientos.csv"]')
  await expect(page.locator('#carpeta-mensaje')).toContainText('movimientos.csv guardado y verificado. Antes se guardó una copia')
  await expect(page.locator('#franja-errores')).toBeHidden()
  const c = await leerCarpeta(page)
  expect(c['movimientos.csv'].texto.endsWith(`\r\nfin;${P.MOV.length - 3}\r\n`)).toBe(true)
  expect(Object.entries(c).find(([k]) => k.startsWith('respaldo/movimientos-'))![1].texto).toBe(mezcla)
  expect(errores).toEqual([])
})

test('elegir una carpeta que ya tiene los archivos de la app (otro teléfono): los lee sin el Excel', async ({ page }) => {
  const { errores } = await preparar(page)
  await simularCarpeta(page)
  page.on('dialog', (d) => d.accept())
  await importarPrototipo(page)
  const valorA = await valor(page)
  // Como un teléfono nuevo: sin nada guardado en el navegador, con la misma carpeta.
  await page.evaluate(async () => {
    await new Promise((ok) => {
      const r = indexedDB.deleteDatabase('app-inversiones')
      r.onsuccess = r.onerror = r.onblocked = ok
    })
  })
  await page.reload()
  await expect(page.locator('#inicio')).toBeVisible()
  await page.click('#btn-carpeta-inicio')
  await expect(page.locator('#v-cartera')).toBeVisible()
  await expect(page.locator('#t-valor')).toHaveText(valorA)
  expect(errores).toEqual([])
})
