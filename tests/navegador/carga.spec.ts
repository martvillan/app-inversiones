// Carga y edición de movimientos (etapa 3), sobre la carpeta simulada con los
// datos inventados del prototipo importados. Todo con datos inventados.
import { expect, test, type Page } from '@playwright/test'
import { abrirAjustes, captura, preparar } from './ayudantes'
import { escribirAfuera, importarPrototipo, leerCarpeta, simularCarpeta, valor } from './ayudantes-carpeta'
import { P } from './simulacion'

const HOY = P.HOY // 20/12/2026
const HOY_AR = `${HOY.slice(8, 10)}/${HOY.slice(5, 7)}/${HOY.slice(0, 4)}`
// KO: u$s 74,50 hoy, ratio 5, CCL $ 1.748,2 → el CEDEAR, $ 26.048.

const mov = async (page: Page) => (await leerCarpeta(page))['movimientos.csv'].texto
const lineas = (t: string) => t.split('\r\n').filter(Boolean)
const tenenciaKO = async (page: Page) => Number((await page.locator('#carga-info').innerText()).match(/ten[ée]s ([\d.]+) CEDEARs/)![1].replace(/\./g, ''))

async function elegirPapel(page: Page, texto: string, ticker: string) {
  await page.fill('#carga-ticker', texto)
  await page.click(`#carga-sug [data-ticker="${ticker}"]`)
  await expect(page.locator('#carga-ticker')).toHaveValue(ticker)
}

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

test('cargar una compra de prueba y borrarla: la cartera y movimientos.csv quedan como estaban', async ({ page }) => {
  const { errores, dialogos } = await preparada(page)
  const valorAntes = await valor(page)
  const movAntes = await mov(page)
  const n = lineas(movAntes).length - 2 // sin encabezado ni «fin»

  // Botón fijo «Cargar»: Compra, fecha de hoy, CCL de hoy precargado.
  await page.click('#btn-cargar')
  await expect(page.locator('#carga-op .on')).toHaveText('Compra')
  await expect(page.locator('#carga-fecha')).toHaveValue(HOY)
  await expect(page.locator('#carga-fecha')).toHaveAttribute('max', HOY)
  await expect(page.locator('#carga-ccl')).toHaveValue('1748,2')
  await expect(page.locator('#carga-ccl-auto')).toHaveText('de hoy')
  // Papel solo del catálogo, buscando por empresa.
  await page.fill('#carga-ticker', 'coca')
  await expect(page.locator('#carga-sug button')).toHaveText(['KOCoca-Cola'])
  await page.fill('#carga-ticker', 'ZZZ')
  await expect(page.locator('#carga-sug')).toContainText('No está en el catálogo.')
  await elegirPapel(page, 'coca', 'KO')
  await expect(page.locator('#carga-info')).toContainText(/^Coca-Cola · ratio 5:1 · tenés [\d.]+ CEDEARs$/)
  const q = await tenenciaKO(page)
  await page.fill('#carga-cantidad', '3')
  await page.fill('#carga-precio', '26.000')
  // Comisión: 26.000 × 3 × 0,8% = 624.
  await expect(page.locator('#carga-comision')).toHaveValue('624')
  await expect(page.locator('#carga-com-auto')).toHaveText('0,8%')
  await expect(page.locator('#carga-totales')).toContainText('Monto$ 78.000')
  await expect(page.locator('#carga-totales')).toContainText('Total con comisión$ 78.624')
  await expect(page.locator('#carga-totales')).toContainText('En dólaresu$s 44,97')
  await expect(page.locator('.form-mov .msg.w, .form-mov .msg.e')).toHaveCount(0)
  await captura(page, '18-cargar', false)
  await page.click('#carga-guardar')
  await expect(page.locator('#aviso-flotante')).toContainText(`Guardado: Compra KO · ${HOY_AR} · 3 CEDEARs · a $ 26.000. Verificado.`)
  await expect(page.locator('#ov')).not.toHaveClass(/open/)

  // movimientos.csv: la fila nueva al final, con id, y la línea de control.
  const movDespues = await mov(page)
  expect(lineas(movDespues).slice(0, -2)).toEqual(lineas(movAntes).slice(0, -1))
  expect(lineas(movDespues).at(-2)).toBe(`m${String(n + 1).padStart(4, '0')};${HOY_AR};Compra;KO;3;26000;624;1748,2;;`)
  expect(lineas(movDespues).at(-1)).toBe(`fin;${n + 1}`)
  await expect(page.locator('#t-valor')).not.toHaveText(valorAntes)

  // Ajustes › Movimientos: el nuevo arriba; editarlo y después borrarlo.
  await abrirAjustes(page, 'movimientos')
  await expect(page.locator('#movs-cuenta')).toHaveText(`${(n + 1).toLocaleString('es-AR')} movimientos`)
  const primera = page.locator('#movs-lista .mov-fila').first()
  await expect(primera).toContainText(`KO Compra${HOY_AR}+3 CEDEARs$ 78.000 · CCL 1.748`)
  await captura(page, '19-movimientos', false)
  await primera.click()
  await expect(page.locator('#hoja-dinamica .sh')).toContainText('Editar movimiento')
  await expect(page.locator('#carga-cantidad')).toHaveValue('3')
  // Al editar, la comisión no se recalcula sola.
  await page.fill('#carga-cantidad', '4')
  await expect(page.locator('#carga-comision')).toHaveValue('624')
  await page.click('#carga-guardar')
  await expect(page.locator('#aviso-flotante')).toContainText('Guardado el cambio: Compra KO')
  await expect(page.locator('[data-pag="movimientos"]')).toBeVisible()
  expect(lineas(await mov(page)).at(-2)).toBe(`m${String(n + 1).padStart(4, '0')};${HOY_AR};Compra;KO;4;26000;624;1748,2;;`)
  await page.locator('#movs-lista .mov-fila').first().click()
  await page.click('#carga-borrar')
  expect(dialogos.at(-1)).toBe(`¿Borrar este movimiento?\n\nCompra KO · ${HOY_AR} · 4 CEDEARs · a $ 26.000\n\nAntes se guarda una copia de movimientos.csv en respaldo/.`)
  await expect(page.locator('#aviso-flotante')).toContainText(`Borrado: Compra KO · ${HOY_AR} · 4 CEDEARs · a $ 26.000. Verificado.`)
  await expect(page.locator('#movs-cuenta')).toHaveText(`${n.toLocaleString('es-AR')} movimientos`)

  // Todo como antes, con las copias en respaldo/.
  expect(await mov(page)).toBe(movAntes)
  await page.click('#sheet [data-cerrar]:visible')
  await expect(page.locator('#t-valor')).toHaveText(valorAntes)
  const c = await leerCarpeta(page)
  expect(Object.keys(c).filter((k) => k.startsWith('respaldo/movimientos-')).length).toBe(3)
  await page.click('#btn-cargar')
  await elegirPapel(page, 'KO', 'KO')
  expect(await tenenciaKO(page)).toBe(q)
  expect(errores).toEqual([])
})

test('validaciones: venta de más y fecha futura son errores (no guarda); precio, CCL y duplicado, avisos', async ({ page }) => {
  const { errores } = await preparada(page)
  const movAntes = await mov(page)
  await page.click('#btn-cargar')
  await page.click('#carga-op [data-op="Venta"]')
  await elegirPapel(page, 'KO', 'KO')
  const q = await tenenciaKO(page)
  await page.fill('#carga-cantidad', String(q + 1))
  await page.fill('#carga-precio', '26000')
  await expect(page.locator('[data-m="cantidad"]')).toHaveText(`Al ${HOY_AR} tenés ${q.toLocaleString('es-AR')} CEDEARs de KO: no podés vender más.`)
  await page.click('#carga-guardar')
  await expect(page.locator('#carga-mensaje')).toHaveText('Revisá los campos marcados.')
  await expect(page.locator('#carga-cantidad')).toBeFocused()
  // Antes de la primera compra de KO no había tenencia.
  await page.fill('#carga-cantidad', '1')
  await page.fill('#carga-fecha', '2024-01-02')
  await expect(page.locator('[data-m="cantidad"]')).toHaveText('Al 02/01/2024 tenés 0 CEDEARs de KO: no podés vender más.')
  await page.fill('#carga-fecha', '2026-12-21')
  await expect(page.locator('[data-m="fecha"]')).toHaveText('La fecha no puede ser futura.')
  await page.fill('#carga-fecha', HOY)
  await expect(page.locator('.form-mov .msg.e')).toHaveCount(0)
  // Avisos: precio a más de 15% del CEDEAR de hoy; CCL a más de 25% del de hoy.
  await page.fill('#carga-precio', '30.000')
  await expect(page.locator('[data-m="precio"]')).toHaveText('Se aleja +15% del precio del CEDEAR de hoy ($ 26.048). ¿Es el papel correcto?')
  await page.fill('#carga-precio', '29.900')
  await expect(page.locator('[data-m="precio"]')).toHaveText('')
  await page.fill('#carga-ccl', '2.200')
  await expect(page.locator('[data-m="ccl"]')).toHaveText('Muy distinto del CCL de hoy ($ 1.748).')
  await expect(page.locator('#carga-ccl-auto')).toBeHidden()
  await captura(page, '20-avisos', false)
  expect(await mov(page)).toBe(movAntes)

  // Posible duplicado: el mismo dividendo que ya está cargado.
  const div = P.MOV.find((m) => m.op === 'D' && m.t === 'KO')!
  await page.click('#carga-op [data-op="Dividendo"]')
  await page.fill('#carga-fecha', div.date)
  await page.fill('#carga-dividendo', String(div.usd).replace('.', ','))
  await expect(page.locator('[data-m="general"]')).toHaveText('Ya hay un movimiento igual ese día. ¿Es un duplicado?')
  await expect(page.locator('#carga-precio')).toBeHidden()
  expect(errores).toEqual([])
})

test('split o cambio de ratio desde la ficha del papel: reverse split con «±», actualiza el catálogo; borrarlo lo deja como estaba', async ({ page }) => {
  const { errores, dialogos } = await preparada(page)
  const catAntes = (await leerCarpeta(page))['catalogo.csv'].texto
  const movAntes = await mov(page)
  // La carga ya no tiene «Ratio»: Compra, Dividendo, Venta.
  await page.click('#btn-cargar')
  await expect(page.locator('#carga-op button')).toHaveText(['Compra', 'Dividendo', 'Venta'])
  await page.click('#sheet [data-cerrar]:visible')
  // Ajustes › Catálogo › KO › Split o cambio de ratio.
  await abrirAjustes(page, 'catalogo')
  await page.fill('#cat-buscar', 'coca')
  await page.click('#cat-lista [data-papel="KO"]')
  await expect(page.locator('#papel-ratio')).toHaveValue('5')
  await expect(page.locator('#papel-cambio-ratio')).toHaveText('Split o cambio de ratio')
  await page.click('#papel-cambio-ratio')
  await expect(page.locator('#hoja-dinamica .sh .nm b')).toHaveText('Split o cambio de ratio')
  await expect(page.locator('#carga-op')).toHaveCount(0)
  await expect(page.locator('#carga-ticker')).toHaveValue('KO')
  await expect(page.locator('#carga-ticker')).toHaveJSProperty('readOnly', true)
  const q = await tenenciaKO(page)
  await expect(page.locator('#carga-ratio')).toHaveValue('5')
  await expect(page.locator('#carga-ayuda-ratio')).toBeVisible()
  // Reverse split: «±» cambia el signo. Dejar la tenencia en cero es error.
  await page.fill('#carga-cantidad', String(q))
  await page.click('#carga-signo')
  await expect(page.locator('#carga-cantidad')).toHaveValue(`-${q}`)
  await expect(page.locator('.form-mov .msg.e')).toContainText(`un reverse split tiene que dejar al menos 1 (te quedarían 0)`)
  // Reverse split 1:2 con el ratio igual: CEDEARs a la mitad, sin aviso.
  await page.fill('#carga-cantidad', String(-q / 2))
  await expect(page.locator('#carga-totales')).toContainText(`CEDEARs${q.toLocaleString('es-AR')} → ${(q / 2).toLocaleString('es-AR')}`)
  await expect(page.locator('#carga-totales')).toContainText('En EE.UU.reverse split 1:2')
  await expect(page.locator('.form-mov .msg.e')).toHaveCount(0)
  await captura(page, '21-reverse-split', false)
  // El que se guarda: cambio de ratio del CEDEAR a 10:1, con los CEDEARs duplicados.
  await page.click('#carga-signo')
  await expect(page.locator('#carga-cantidad')).toHaveValue(String(q / 2))
  await page.fill('#carga-cantidad', String(q))
  await page.fill('#carga-ratio', '10')
  await expect(page.locator('#carga-totales')).toContainText(`CEDEARs${q.toLocaleString('es-AR')} → ${(2 * q).toLocaleString('es-AR')}`)
  await expect(page.locator('#carga-totales')).toContainText('Ratio5:1 → 10:1')
  await expect(page.locator('#carga-totales')).toContainText('En EE.UU.sin split')
  await captura(page, '21-ratio', false)
  await page.click('#carga-guardar')
  await expect(page.locator('#aviso-flotante')).toContainText('Ratio de KO en el catálogo: 5:1 → 10:1.')
  const c = await leerCarpeta(page)
  expect(c['catalogo.csv'].texto).toContain('\r\nKO;Coca-Cola;Consumo;United Kingdom;10\r\n')
  expect(c['catalogo.csv'].texto.replace(';10\r\n', ';5\r\n')).toBe(catAntes)
  // Vuelve a la ficha, actualizada: ratio nuevo y el cambio en la lista.
  await expect(page.locator('#papel-ratio')).toHaveValue('10')
  await expect(page.locator('#papel-info [data-mov]')).toHaveCount(1)
  await page.locator('#papel-info').scrollIntoViewIfNeeded()
  await captura(page, '33-ficha', false)
  // Tocarlo abre su formulario de cambio de ratio, para editar o borrar.
  await page.click('#papel-info [data-mov]')
  await expect(page.locator('#hoja-dinamica .sh .nm b')).toHaveText('Editar split o cambio de ratio')
  await page.click('#carga-borrar')
  await expect(page.locator('#aviso-flotante')).toContainText('Borrado: Split o cambio de ratio KO')
  expect(dialogos.at(-1)).toContain('El ratio de KO en el catálogo vuelve de 10:1 a 5:1.')
  const d = await leerCarpeta(page)
  expect(d['catalogo.csv'].texto).toBe(catAntes)
  expect(d['movimientos.csv'].texto).toBe(movAntes)
  await expect(page.locator('#papel-ratio')).toHaveValue('5')
  // Los cambios de ratio ya cargados siguen en Ajustes › Movimientos (filtro Ratio).
  await page.click('#sheet [data-cerrar]:visible')
  await abrirAjustes(page, 'movimientos')
  await expect(page.locator('#movs-filtro button')).toHaveText(['Todas', 'Compra', 'Dividendo', 'Venta', 'Split o cambio de ratio'])
  expect(errores).toEqual([])
})

test('comisión en Ajustes › Carga: se guarda en ajustes.csv y se usa en las cargas nuevas', async ({ page }) => {
  const { errores } = await preparada(page)
  await abrirAjustes(page)
  await expect(page.locator('#input-comision')).toHaveValue('0,8')
  await page.fill('#input-comision', '25')
  await page.locator('#input-comision').blur()
  await expect(page.locator('#fila-comision')).toHaveText('Tiene que ser un número entre 0 y 20.')
  await expect(page.locator('#input-comision')).toHaveValue('0,8')
  await page.fill('#input-comision', '0,6')
  await page.locator('#input-comision').blur()
  await expect(page.locator('#fila-comision')).toHaveText('Guardada y verificada: 0,6%. No cambia los movimientos ya cargados.')
  expect((await leerCarpeta(page))['ajustes.csv'].texto).toBe('\uFEFFclave;valor\r\ncomision_pct;0,6\r\nfin;1\r\n')
  await page.click('#sheet [data-cerrar]:visible')
  await page.click('#btn-cargar')
  await elegirPapel(page, 'KO', 'KO')
  await page.fill('#carga-cantidad', '10')
  await page.fill('#carga-precio', '26000')
  await expect(page.locator('#carga-comision')).toHaveValue('1560')
  await expect(page.locator('#carga-com-auto')).toHaveText('0,6%')
  expect(errores).toEqual([])
})

test('si movimientos.csv cambió en la carpeta mientras se cargaba, no se guarda: avisa y carga la versión nueva', async ({ page }) => {
  const { errores } = await preparada(page)
  await page.click('#btn-cargar')
  await elegirPapel(page, 'KO', 'KO')
  await page.fill('#carga-cantidad', '1')
  await page.fill('#carga-precio', '26000')
  // Llega otra versión por Syncthing (sin el último movimiento).
  const l = lineas(await mov(page))
  const nuevo = [...l.slice(0, -2), `fin;${l.length - 3}`, ''].join('\r\n')
  await escribirAfuera(page, 'movimientos.csv', nuevo)
  await page.click('#carga-guardar')
  await expect(page.locator('#carga-mensaje')).toHaveText(
    'movimientos.csv cambió en otro lado desde la última lectura: no se guardó nada. Se cargó la versión de la carpeta: revisá y volvé a guardar.',
  )
  expect(await mov(page)).toBe(nuevo)
  // El formulario sigue: al volver a guardar, se guarda sobre la versión nueva.
  await page.click('#carga-guardar')
  await expect(page.locator('#aviso-flotante')).toContainText('Guardado: Compra KO')
  expect(lineas(await mov(page)).at(-1)).toBe(`fin;${l.length - 2}`)
  expect(errores).toEqual([])
})
