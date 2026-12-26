// Pantallas con los datos inventados del prototipo y las fuentes simuladas.
import { expect, test, type Page } from '@playwright/test'
import { planillaDe, TITULOS_CAT, TITULOS_MOV } from '../generar'
import { abrirAjustes, captura, cargarDatos, esperarEnvioGuardado, HOY, mirarArchivos, preparar } from './ayudantes'
import { codigoPais } from '../../src/paises'
import { FUERA_DE_MOVIMIENTOS, P, PAISES_EN_INGLES, planillaPrototipo } from './simulacion'

test('Cartera, detalle y ventas', async ({ page }) => {
  const { errores, contadores } = await preparar(page)
  await cargarDatos(page)
  const abiertos = Object.values(P.NOW.P).filter((p) => p.q > 0).length
  await expect(page.locator('#lista-papeles .card')).toHaveCount(abiertos)
  await expect(page.locator('#t-valor')).toHaveText(/^u\$s [\d.]+,\d\d$/)
  await expect(page.locator('#ccl-hoy')).toHaveText('$ 1.748')
  // Los de relleno se piden pero no se muestran en las pestañas (solo en la ventana del archivo).
  await expect.poll(() => contadores.precios.length).toBeGreaterThan(abiertos)
  for (const v of ['#v-cartera', '#v-analisis', '#v-dividendos']) await expect(page.locator(v)).not.toContainText('PEP')
  await captura(page, '1-cartera')

  await page.click('#lista-papeles .card >> nth=0')
  await expect(page.locator('#sheet')).toContainText('Precio del CEDEAR')
  await expect(page.locator('#sheet')).toContainText('Contra SPY')
  await page.waitForTimeout(300)
  await captura(page, '2-detalle', false)
  // Atrás (Android) cierra la ventana y deja la app donde estaba.
  await page.goBack()
  await expect(page.locator('#ov')).not.toHaveClass(/show/)
  await expect(page.locator('#v-cartera')).toBeVisible()

  await page.click('#ver-ventas')
  await expect(page.locator('#sheet .lista-ventas .mv')).toHaveCount(P.NOW.sales.length)
  // Cerrar con ✕ también consume la entrada: no queda un Atrás «vacío».
  await page.click('#sheet [data-cerrar]:visible')
  await expect(page.locator('#ov')).not.toHaveClass(/show/)
  expect(await page.evaluate(() => history.state)).toBeNull()

  // Panel: sin tilde; Dividendos siempre visible, con centavos, y el
  // Resultado los incluye siempre.
  await expect(page.locator('#v-cartera .con-div')).toHaveCount(0)
  const totalDiv = Object.values(P.NOW.P).reduce((a, p) => a + p.div, 0)
  const u2 = (x: number) => x.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  await expect(page.locator('#t-resultado .kv', { hasText: 'Dividendos' }).locator('b')).toHaveText(`+u$s ${u2(totalDiv)}`)
  // Montos en u$s con dos decimales en todas las pantallas.
  await expect(page.locator('#t-valor')).toHaveText(/^u\$s [\d.]+,\d\d$/)
  await expect(page.locator('#lista-papeles .card .am b').first()).toHaveText(/^u\$s [\d.]+,\d\d$/)

  // u$s → $: pesos sin decimales.
  await page.click('#moneda [data-moneda="ARS"]')
  await expect(page.locator('#t-valor')).toHaveText(/^\$ [\d.]+$/)
  await expect(page.locator('#t-resultado')).toContainText('Dividendos')
  await captura(page, '3-cartera-pesos')
  expect(errores).toEqual([])
})

test('Análisis: filtros, Contra SPY, tabla, tortas y mapa', async ({ page }) => {
  const { errores } = await preparar(page)
  await cargarDatos(page)
  await page.click('#pestanas [data-pestana="analisis"]')
  await expect(page.locator('#vs')).toContainText('Tu cartera')
  await expect(page.locator('#tabla-cierres tr')).not.toHaveCount(0)
  await expect(page.locator('#mapa path').first()).toBeAttached({ timeout: 10_000 })
  await expect(page.locator('#torta-sector svg')).toBeVisible()
  // Mapa: Estados Unidos y Reino Unido (en inglés en el Catálogo) se pintan
  // de violeta; los países sin papeles quedan en gris oscuro.
  const fondo = 'rgb(42, 42, 49)'
  for (const k of ['US', 'GB', 'AR', 'BR']) await expect(page.locator(`#mapa path[data-pais="${k}"]`)).not.toHaveAttribute('fill', '#2a2a31')
  await expect(page.locator('#mapa path[data-pais="FR"]')).toHaveAttribute('fill', '#2a2a31')
  await expect(page.locator('#mapa path[data-pais="US"]')).toHaveAttribute('fill', '#7a5cdb') // el mayor
  await expect(page.locator('#mapa-lista .sin-pais')).toHaveCount(0)
  // Los puntos de la lista usan el mismo violeta que el mapa.
  const puntoUS = page.locator('#mapa-lista div', { hasText: 'United States' }).locator('i')
  await expect(puntoUS).toHaveCSS('background-color', 'rgb(122, 92, 219)')
  expect(await page.locator('#mapa-lista i').evaluateAll((l) => l.map((i) => getComputedStyle(i).backgroundColor))).not.toContain(fondo)
  await captura(page, '4-analisis')
  // La tilde «Con dividendos» está solo en Análisis y cambia sus resultados.
  await page.click('#filtros summary')
  const vs = await page.locator('#vs').innerText()
  await page.locator('#filtros .con-div').check()
  await expect(page.locator('#f-resumen')).toContainText('con dividendos')
  await expect(page.locator('#vs')).not.toHaveText(vs)
  await page.locator('#filtros .con-div').uncheck()
  await page.click('#filtros summary')
  // Resultado por período: sin «(en curso)».
  await expect(page.locator('#tabla-cierres')).not.toContainText('en curso')
  // Torta por papel: 9 + Otros; «Ver todos» despliega los de Otros, con punto gris.
  const abiertos = Object.values(P.NOW.P).filter((p) => p.q > 0).length
  await expect(page.locator('#torta-papel .pl > div')).toHaveCount(10)
  await expect(page.locator('#torta-papel .pl > div').last()).toContainText(`Otros (${abiertos - 9})`)
  await expect(page.locator('#torta-papel .ver-todos > div').first()).toBeHidden()
  await page.click('#torta-papel .ver-todos summary')
  await expect(page.locator('#torta-papel .ver-todos > div')).toHaveCount(abiertos - 9)
  await expect(page.locator('#torta-papel .ver-todos > div i').first()).toHaveCSS('background-color', 'rgb(156, 156, 168)')
  await expect(page.locator('#torta-papel .ver-todos > div b').first()).toHaveText(/^\d+,\d%$/)
  await page.locator('#torta-papel').scrollIntoViewIfNeeded()
  await captura(page, '4b-torta-ver-todos', false)
  await page.click('#filtros summary')
  await page.click('#f-periodo [data-v="12"]')
  await page.click('#f-sector button:has-text("Tecnología")')
  await expect(page.locator('#f-resumen')).toHaveText('12 meses · Tecnología')
  await page.click('#cierre-seg [data-v="m"]')
  await expect(page.locator('#tabla-cierres th').first()).toHaveText('Mes')
  await captura(page, '5-analisis-filtros')
  expect(errores).toEqual([])
})

test('Dividendos: años, barras, calendario y tabla', async ({ page }) => {
  const { errores } = await preparar(page)
  await cargarDatos(page)
  await page.click('#pestanas [data-pestana="dividendos"]')
  await expect(page.locator('#anios button')).toHaveCount(3) // Todos, 2025, 2026
  await expect(page.locator('#d-barras rect').first()).toBeAttached()
  await captura(page, '6-dividendos')
  await page.click('#anios [data-anio="2026"]')
  await expect(page.locator('#calendario .mo')).toHaveCount(12)
  await page.click('#calendario .mo:not([disabled]) >> nth=0')
  await expect(page.locator('#d-mes .mv').first()).toBeVisible()
  // Cada dividendo con centavos.
  await expect(page.locator('#d-mes .mv .r').first()).toHaveText(/^\+u\$s [\d.]+,\d\d$/)
  await captura(page, '7-dividendos-2026')

  // Por año: papeles por total (mayor a menor), años del más reciente al más viejo y fila de totales;
  // los valores son los de los movimientos.
  const u2 = (x: number) => `u$s ${x.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const porPapel = new Map<string, Map<string, number>>()
  for (const m of P.MOV.filter((x) => x.op === 'D')) {
    const y = m.date.slice(0, 4)
    const t = porPapel.get(m.t) ?? new Map<string, number>()
    t.set(y, (t.get(y) ?? 0) + m.usd!)
    porPapel.set(m.t, t)
  }
  const anios = [...new Set([...porPapel.values()].flatMap((t) => [...t.keys()]))].sort().reverse()
  const total = (t: Map<string, number>) => [...t.values()].reduce((a, b) => a + b, 0)
  const orden = [...porPapel].sort((a, b) => total(b[1]) - total(a[1]))
  const tabla = page.locator('#tabla-div-anios')
  await expect(tabla.locator('tr').first()).toHaveText(['Papel', ...anios, 'Total'].join(''))
  await expect(tabla.locator('tr[data-ticker]')).toHaveCount(orden.length)
  for (const [i, [t, m]] of orden.entries())
    await expect(tabla.locator('tr[data-ticker]').nth(i)).toHaveText([t, ...anios.map((y) => (m.get(y) ? u2(m.get(y)!) : '—')), u2(total(m))].join(''))
  const totalAnio = (y: string) => [...porPapel.values()].reduce((a, t) => a + (t.get(y) ?? 0), 0)
  await expect(tabla.locator('tr.totales')).toHaveText(['Total', ...anios.map((y) => u2(totalAnio(y))), u2(anios.reduce((a, y) => a + totalAnio(y), 0))].join(''))
  // La primera columna queda fija al desplazarse de costado.
  await expect(tabla.locator('td').first()).toHaveCSS('position', 'sticky')
  await tabla.locator('..').evaluate((d) => (d.scrollLeft = 1000))
  const x = await tabla.locator('tr[data-ticker] td').first().evaluate((c) => c.getBoundingClientRect().left - c.closest('.scroll')!.getBoundingClientRect().left)
  expect(Math.abs(x)).toBeLessThan(1)
  await tabla.scrollIntoViewIfNeeded()
  await captura(page, '7-dividendos-por-anio', false)

  // Detalle del papel que más cobró: «Dividendos por año», el más reciente arriba, con los mismos totales.
  const [t0, m0] = orden[0]
  await page.click('#pestanas [data-pestana="cartera"]')
  await page.click(`#lista-papeles .card[data-ticker="${t0}"]`)
  const filas = page.locator('#div-anios .kv')
  await expect(filas).toHaveCount(m0.size)
  const anios0 = [...m0.keys()].sort().reverse()
  for (const [i, y] of anios0.entries()) {
    await expect(filas.nth(i).locator('span').first()).toHaveText(y)
    await expect(filas.nth(i).locator('b')).toHaveText(new RegExp(`^${u2(m0.get(y)!).replace(/[$.]/g, '\\$&')} · [\\d,]+%$`))
  }
  await page.waitForTimeout(400)
  await page.locator('#div-anios').scrollIntoViewIfNeeded()
  await captura(page, '2-detalle-dividendos-por-anio', false)
  expect(errores).toEqual([])
})

test('historial: la primera descarga se corta en 45 y sigue una hora después', async ({ page }) => {
  const { contadores } = await preparar(page)
  await cargarDatos(page)
  await expect.poll(() => contadores.historial.length).toBe(45)
  await esperarEnvioGuardado(page, 45)
  await abrirAjustes(page, 'historial')
  await expect(page.locator('#historial-estado')).toContainText('Pendientes')
  await page.waitForTimeout(400)
  await captura(page, '8-archivo', false)
  await page.click('#sheet [data-cerrar]:visible')
  // Una hora después, al volver a la app, sigue con el resto.
  await page.clock.setFixedTime(new Date(HOY.getTime() + 61 * 60_000))
  await page.reload()
  await expect.poll(() => contadores.historial.length).toBeGreaterThan(45)
  await expect.poll(() => new Set(contadores.historial).size).toBe(contadores.historial.length)
  await abrirAjustes(page, 'historial')
  await expect(page.locator('#historial-estado')).not.toContainText('Pendientes')
  await page.click('#sheet [data-cerrar]:visible')
  await page.click('#pestanas [data-pestana="analisis"]')
  // Con el historial completo, SPY tiene datos.
  await expect(page.locator('#vs')).not.toContainText('Sin datos')
  await expect(page.locator('#tabla-cierres')).not.toContainText('Sin datos')
  await captura(page, '9-analisis-completo')
})

test('errores en los archivos: franja con acceso a la ventana', async ({ page }) => {
  await preparar(page)
  const csv = (filas: string[]) => ({ name: 'movimientos.csv', mimeType: 'text/csv', buffer: Buffer.from(['id;fecha;operacion;ticker;cantidad;precio_ars;comision_ars;ccl;dividendo_usd;ratio_nuevo', ...filas, `fin;${filas.length}`, ''].join('\r\n')) })
  await mirarArchivos(page, [
    csv(['m0001;10/01/2025;Compra;KO;10;20000;160;1200;;', 'm0002;30/13/2025;Compra;KO;1;20000;;1200;;', 'm0003;11/01/2025;Compra;XYZ;1;20000;;1200;;']),
    { name: 'catalogo.csv', mimeType: 'text/csv', buffer: Buffer.from('ticker;empresa;sector;pais;ratio\r\nKO;Coca-Cola;Consumo;United States;5\r\nfin;1\r\n') },
  ])
  await expect(page.locator('#franja-errores')).toBeVisible()
  await expect(page.locator('#franja-errores-texto')).toHaveText(/^Los archivos de la app tienen \d+ errores?\.$/)
  await page.click('#btn-ver-errores')
  await expect(page.locator('[data-pag="carpeta"]')).toBeVisible()
  await expect(page.locator('#tabla-errores tr').nth(1)).toBeVisible()
  await expect(page.locator('#errores-titulo')).toHaveText('Errores en los archivos')
  await page.waitForTimeout(400)
  await captura(page, '10-errores')
  // Punto en el engranaje y en la fila Carpeta de datos; «‹» vuelve a Ajustes.
  await expect(page.locator('#punto-ajustes')).toBeVisible()
  await page.click('[data-pag="carpeta"] [data-atras]')
  await expect(page.locator('[data-pag="ajustes"]')).toBeVisible()
  await expect(page.locator('#punto-carpeta')).toBeVisible()
})

test('Ajustes: niveles con «‹», ✕ y «Atrás» de Android; cada página muestra lo suyo', async ({ page }) => {
  const { errores } = await preparar(page)
  await cargarDatos(page)
  const visible = (pag: string) => expect(page.locator(`[data-pag="${pag}"]`)).toBeVisible()
  const cerrada = () => expect(page.locator('.ov.show')).toHaveCount(0)

  // Primer nivel: grupos y resumen de cada fila.
  await abrirAjustes(page)
  await visible('ajustes')
  await expect(page.locator('[data-pag="ajustes"] .sec')).toHaveText(['Datos', 'Carga', 'Archivos', 'Apariencia', 'Fuentes', 'App'])
  await expect(page.locator('[data-pag="ajustes"] [data-atras]')).toBeHidden()
  await expect(page.locator('#fila-movimientos')).toHaveText(`${P.MOV.length} usados`)
  await expect(page.locator('#fila-catalogo')).toHaveText(/^\d+ papeles$/)
  await expect(page.locator('#fila-carpeta')).toHaveText(/^Solo para mirar · leídos /)
  await expect(page.locator('#fila-exportar')).toHaveText('Descarga un .xlsx nuevo con movimientos, catálogo y relleno')
  await expect(page.locator('#fila-diagnostico')).toHaveText('Sin diagnóstico')
  await page.waitForTimeout(300)
  await captura(page, '12-ajustes', false)

  // Catálogo: tabla A-Z con los datos de la hoja Catálogo.
  await page.click('[data-ir="catalogo"]')
  await visible('catalogo')
  await expect(page.locator('[data-pag="ajustes"]')).toBeHidden()
  const filas = page.locator('#tabla-catalogo tr')
  await expect(filas.first()).toHaveText('TickerEmpresaSectorPaísRatio')
  const tickers = await page.locator('#tabla-catalogo tr td:first-child').allInnerTexts()
  expect(tickers.length).toBe(Object.keys(P.CAT).length + FUERA_DE_MOVIMIENTOS.length)
  expect(tickers).toEqual([...tickers].sort((a, b) => a.localeCompare(b)))

  // «Atrás» de Android: vuelve un nivel; desde el primero, cierra.
  await page.goBack()
  await visible('ajustes')
  await page.goBack() // enseguida, sin esperar la animación: no se vuelve a abrir
  await cerrada()
  await page.waitForTimeout(300)
  await cerrada()

  // ✕ desde el segundo nivel cierra todo y saca sus dos entradas del historial.
  const entrada = () => page.evaluate(() => JSON.stringify(history.state))
  const antes = await entrada()
  await abrirAjustes(page, 'historial')
  await visible('historial')
  await page.click('[data-pag="historial"] [data-cerrar]')
  await cerrada()
  await expect.poll(entrada).toBe(antes)
  await expect(page.locator('#v-cartera')).toBeVisible()

  // «‹» vuelve y conserva la altura del primer nivel.
  await abrirAjustes(page)
  await page.locator('[data-pag="ajustes"] [data-ir="diagnostico"]').scrollIntoViewIfNeeded()
  const alto = await page.locator('#sheet').evaluate((s) => s.scrollTop)
  expect(alto).toBeGreaterThan(0)
  await page.click('[data-pag="ajustes"] [data-ir="diagnostico"]')
  await visible('diagnostico')
  await expect(page.locator('#diagnostico-vacio')).toBeVisible()
  expect(await page.locator('#sheet').evaluate((s) => s.scrollTop)).toBe(0)
  await page.click('[data-pag="diagnostico"] [data-atras]')
  await visible('ajustes')
  expect(await page.locator('#sheet').evaluate((s) => s.scrollTop)).toBe(alto)
  await page.keyboard.press('Escape')
  await cerrada()

  // El detalle de un papel sigue cerrándose con un solo «Atrás».
  await page.locator('#lista-papeles .card').first().click()
  await expect(page.locator('#hoja-dinamica .sh')).toBeVisible()
  await expect(page.locator('#hoja-dinamica [data-atras]')).toHaveCount(0)
  await page.goBack()
  await cerrada()
  expect(errores).toEqual([])
})

test('tema OLED: fondo negro, tarjetas visibles, barra de estado y se mantiene al reabrir', async ({ page }) => {
  const { errores } = await preparar(page)
  await cargarDatos(page)
  const fondo = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  const barra = () => page.locator('meta[name="theme-color"]').getAttribute('content')
  expect(await fondo()).toBe('rgb(22, 22, 26)')
  expect(await barra()).toBe('#16161a')

  await abrirAjustes(page)
  await expect(page.locator('#tema button.on')).toHaveText('Oscuro')
  await page.click('#tema [data-tema="oled"]')
  await expect(page.locator('#tema button.on')).toHaveText('OLED')
  expect(await fondo()).toBe('rgb(0, 0, 0)')
  expect(await barra()).toBe('#000000')
  await captura(page, 'oled-configuracion', false)
  await page.click('#sheet [data-cerrar]:visible')
  await expect(page.locator('.ov.show')).toHaveCount(0)

  // Tarjetas y paneles apenas más claros que el fondo, con los bordes de siempre.
  const tarjeta = page.locator('#lista-papeles .card').first()
  expect(await tarjeta.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(14, 14, 17)')
  expect(await tarjeta.evaluate((e) => getComputedStyle(e).borderTopColor)).toBe('rgb(49, 49, 57)')
  await captura(page, 'oled-cartera')
  for (const p of ['analisis', 'dividendos']) {
    await page.click(`#pestanas [data-pestana="${p}"]`)
    const panel = page.locator(`#v-${p} .panel`).first()
    expect(await panel.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(14, 14, 17)')
    await captura(page, `oled-${p}`)
  }

  // Cerrar y reabrir: sigue en OLED desde el primer dibujo.
  await page.reload()
  expect(await page.evaluate(() => document.documentElement.dataset.tema)).toBe('oled')
  expect(await barra()).toBe('#000000')
  expect(await fondo()).toBe('rgb(0, 0, 0)')
  await abrirAjustes(page)
  await expect(page.locator('#tema button.on')).toHaveText('OLED')

  // Volver a Oscuro.
  await page.click('#tema [data-tema="oscuro"]')
  expect(await fondo()).toBe('rgb(22, 22, 26)')
  expect(await barra()).toBe('#16161a')
  expect(errores).toEqual([])
})

test('solo se piden papeles de Movimientos, SPY y relleno; A-Z por ticker; control de movimientos', async ({ page }) => {
  const { errores, contadores } = await preparar(page)
  await cargarDatos(page)
  await expect.poll(() => contadores.precios.length).toBeGreaterThan(0)
  await expect.poll(() => contadores.historial.length).toBeGreaterThan(0)
  for (const t of FUERA_DE_MOVIMIENTOS) {
    expect(contadores.precios).not.toContain(t)
    expect(contadores.historial).not.toContain(t)
  }
  const enMovimientos = new Set(P.MOV.map((m) => m.t))
  for (const t of Object.keys(P.CAT)) if (!enMovimientos.has(t)) expect(contadores.precios).not.toContain(t)

  await page.click('#orden [data-orden="az"]')
  const tickers = await page.locator('#lista-papeles .card').evaluateAll((cs) => cs.map((c) => c.getAttribute('data-ticker')!))
  expect(tickers).toEqual([...tickers].sort((a, b) => a.localeCompare(b, 'en')))

  await abrirAjustes(page, 'movimientos')
  await expect(page.locator('#control')).toBeVisible()
  const usadas = P.MOV.length
  await expect(page.locator('#control-resumen')).toHaveText(`${usadas} usadas, 0 descartadas.`)
  // Relleno: «‹» vuelve a Ajustes y de ahí a Relleno.
  await page.click('[data-pag="movimientos"] [data-atras]')
  await page.click('[data-ir="relleno"]')
  await expect(page.locator('#relleno-info')).toHaveText(/^Papeles de relleno usados: \d+ \(de relleno\.csv\)\.$/)
  // Lista de los papeles de relleno usados, A-Z, sin papeles propios.
  const lista = (await page.locator('#relleno-lista').innerText()).split(', ')
  expect(lista.length).toBeGreaterThan(10)
  expect(lista).toEqual([...lista].sort())
  expect(lista).toContain('PEP')
  for (const t of P.MOV.map((m) => m.t)) expect(lista).not.toContain(t)
  await captura(page, 'control', false)
  expect(errores).toEqual([])
})

test('un papel en cartera sin precio: total con los demás y aviso', async ({ page }) => {
  const abiertos = Object.entries(P.NOW.P).filter(([, p]) => p.q > 0).map(([t]) => t)
  const falta = abiertos[0]
  const { errores } = await preparar(page, [falta])
  await cargarDatos(page)
  await expect(page.locator('#sin-precio')).toHaveText(`Sin precio: ${falta} (no incluido en el total).`)
  await expect(page.locator('#t-valor')).toHaveText(/^u\$s [\d.]+,\d\d$/)
  await expect(page.locator('#t-resultado .kv', { hasText: 'Cartera' }).locator('b')).not.toHaveText('Sin datos')
  await expect(page.locator(`#lista-papeles .card[data-ticker="${falta}"] .nm small`)).toHaveText('— cartera')
  await abrirAjustes(page, 'precios')
  await expect(page.locator('#precios-info')).toContainText(`Sin precio: ${falta}`)
  expect(errores).toEqual([])
})

test('encabezado: ícono en el teléfono, ícono e «Inversiones» en pantallas anchas', async ({ page }) => {
  const { errores } = await preparar(page)
  await cargarDatos(page)
  await expect(page).toHaveTitle('Inversiones')
  const ancho = page.viewportSize()!.width
  await expect(page.locator('.ttl img')).toBeVisible()
  // El ícono se carga (no queda roto).
  expect(await page.locator('.ttl img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true)
  if (ancho >= 700) await expect(page.locator('.ttl span')).toHaveText('Inversiones')
  else await expect(page.locator('.ttl span')).toBeHidden()
  // Nada del encabezado se sale de la pantalla.
  const der = await page.locator('#btn-ajustes').evaluate((b) => b.getBoundingClientRect().right)
  expect(der).toBeLessThanOrEqual(ancho)
  await captura(page, 'encabezado', false)
  expect(errores).toEqual([])
})

test('país no reconocido: aviso en Ajustes › Carpeta de datos y punto gris en la lista', async ({ page }) => {
  const { errores } = await preparar(page)
  await cargarDatos(page, planillaPrototipo({ ...PAISES_EN_INGLES, MELI: 'Narnia' }))
  await expect(page.locator('#punto-ajustes')).toBeVisible()
  await abrirAjustes(page, 'carpeta')
  await expect(page.locator('#lista-advertencias')).toContainText('País no reconocido: «Narnia» (papeles: MELI)')
  await page.click('#sheet [data-cerrar]:visible')
  await page.click('#pestanas [data-pestana="analisis"]')
  await expect(page.locator('#mapa-lista .sin-pais')).toHaveText(/^Narnia/)
  await expect(page.locator('#mapa-lista .sin-pais i')).toHaveCSS('background-color', 'rgb(156, 156, 168)')
  expect(errores).toEqual([])
})

/** Lista de países de Análisis, en orden: nombre, color del punto y color en el mapa (null si no se dibuja o no se reconoce). */
async function coloresMapa(page: Page) {
  await expect(page.locator('#mapa path').first()).toBeAttached({ timeout: 10_000 })
  const { lista, mapa } = await page.evaluate(() => ({
    lista: [...document.querySelectorAll('#mapa-lista > div')].map((d) => ({
      nombre: d.querySelector('span')!.textContent!,
      punto: getComputedStyle(d.querySelector('i')!).backgroundColor,
    })),
    mapa: Object.fromEntries([...document.querySelectorAll<SVGPathElement>('#mapa path')].map((x) => [x.dataset.pais!, getComputedStyle(x).fill])),
  }))
  return lista.map((x) => ({ ...x, mapa: mapa[codigoPais(x.nombre) ?? ''] ?? null }))
}

test('mapa por país: mismos colores en el mapa y en la lista, con filtros y en OLED', async ({ page }) => {
  const MAYOR = 'rgb(122, 92, 219)'
  const GRIS = 'rgb(156, 156, 168)'
  const { errores } = await preparar(page)
  // Inventado: el país más pesado no se reconoce y hay uno reconocido sin dibujo en el mapa.
  await cargarDatos(page, planillaPrototipo({ ...PAISES_EN_INGLES, ...Object.fromEntries(Object.entries(PAISES_EN_INGLES).filter(([, x]) => x === 'United States').map(([t]) => [t, 'Narnia'])), AAPL: 'United States', NVDA: 'Hong Kong' }))
  await page.click('#pestanas [data-pestana="analisis"]')
  const todos = await coloresMapa(page)
  const comprobar = (l: typeof todos) => {
    const reconocidos = l.filter((x) => x.nombre !== 'Narnia')
    expect(reconocidos[0].punto).toBe(MAYOR) // la lista va de mayor a menor
    for (const x of reconocidos) {
      expect([GRIS, 'rgb(42, 42, 49)']).not.toContain(x.punto)
      if (x.nombre !== 'Hong Kong') expect(x.mapa).toBe(x.punto)
    }
  }
  expect(todos.length).toBeGreaterThan(3)
  expect(todos[0]).toEqual({ nombre: 'Narnia', punto: GRIS, mapa: null })
  expect(todos.find((x) => x.nombre === 'Hong Kong')).toMatchObject({ mapa: null })
  comprobar(todos)

  // Filtros: la escala se recalcula con lo que se muestra.
  await page.click('#filtros summary')
  await page.click('#f-sector button:has-text("Tecnología")')
  const sector = await coloresMapa(page)
  expect(sector.length).toBeLessThan(todos.length)
  comprobar(sector)
  await page.click('#f-sector [data-v=""]')
  const menor = todos.at(-1)!
  expect(menor.punto).not.toBe(MAYOR)
  await page.click(`#f-pais [data-v="${menor.nombre}"]`)
  expect((await coloresMapa(page)).map((x) => [x.nombre, x.punto])).toEqual([[menor.nombre, MAYOR]])
  await page.click('#f-pais [data-v=""]')

  // OLED: los mismos colores.
  await abrirAjustes(page)
  await page.click('#tema [data-tema="oled"]')
  await page.click('#sheet [data-cerrar]:visible')
  expect(await coloresMapa(page)).toEqual(todos)
  expect(errores).toEqual([])
})

/** Lee de IndexedDB los tickers con historial y la cola de Tiingo. */
const datosGuardados = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ historial: string[]; cola: string[] }>((ok, mal) => {
        const r = indexedDB.open('app-inversiones')
        r.onerror = () => mal(r.error)
        r.onsuccess = () => {
          const tx = r.result.transaction(['historial', 'kv'], 'readonly')
          const h = tx.objectStore('historial').getAllKeys()
          const t = tx.objectStore('kv').get('tiingo')
          tx.oncomplete = () => {
            r.result.close()
            ok({
              historial: (h.result as string[]).sort(),
              cola: ((t.result?.cola ?? []) as { ticker: string; desde: string; hasta: string }[]).map((p) => `${p.ticker} ${p.desde} ${p.hasta}`),
            })
          }
        }
      }),
  )

test('una versión nueva de la app no pierde el historial de Tiingo ni la cola de pendientes', async ({ page, context }) => {
  const { errores, contadores } = await preparar(page)
  await cargarDatos(page)
  await expect.poll(() => contadores.historial.length).toBe(45)
  await esperarEnvioGuardado(page, 45)
  // Esperar a que el service worker controle la página (hace falta para que haya «versión nueva»).
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await expect(page.locator('#v-cartera')).toBeVisible()
  const antes = await datosGuardados(page)
  expect(antes.historial.length).toBeGreaterThan(0)
  expect(antes.cola.length).toBeGreaterThan(0)
  const pie = await page.locator('#pie-app').innerText()
  expect(pie).toMatch(/Versión \w+\./)

  // Se publica una versión nueva: el aviso aparece y se toca «Actualizar».
  await context.addCookies([{ name: 'version-nueva', value: '1', url: 'http://localhost:4173' }])
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update())
  await expect(page.locator('#aviso-version')).toBeVisible({ timeout: 10_000 })
  await Promise.all([page.waitForEvent('load'), page.click('#btn-actualizar-version')])
  await expect(page.locator('#pie-app')).toContainText('-nueva.', { timeout: 10_000 })
  await expect(page.locator('#v-cartera')).toBeVisible()

  // Mismo historial y misma cola; no se volvió a pedir nada.
  expect(await datosGuardados(page)).toEqual(antes)
  expect(contadores.historial.length).toBe(45)
  await abrirAjustes(page, 'historial')
  await expect(page.locator('#historial-estado')).toContainText(`Pendientes: ${antes.cola.length} pedidos`)
  await page.click('#sheet [data-cerrar]:visible')

  // Una hora después sigue con los pendientes, sin repetir lo ya descargado.
  await page.clock.setFixedTime(new Date(HOY.getTime() + 61 * 60_000))
  await page.reload()
  await expect.poll(() => contadores.historial.length).toBeGreaterThan(45)
  await expect.poll(() => new Set(contadores.historial).size).toBe(contadores.historial.length)
  expect(errores).toEqual([])
})

test('historial: una cola de otra lista (versión anterior u otro archivo) se alinea y se piden mis papeles', async ({ page }) => {
  const { errores, contadores } = await preparar(page)
  await page.goto('/')
  // Como la dejó una versión anterior: tanda de este mes armada con otra lista.
  const viejos = Array.from({ length: 98 }, (_, i) => ({ ticker: `VIEJO${i}`, desde: '2025-06-02', hasta: '2026-11-30' }))
  await page.evaluate(
    (cola) =>
      new Promise<void>((ok, mal) => {
        const r = indexedDB.open('app-inversiones', 2)
        r.onupgradeneeded = () => {
          if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv')
          if (!r.result.objectStoreNames.contains('historial')) r.result.createObjectStore('historial')
        }
        r.onerror = () => mal(r.error)
        r.onsuccess = () => {
          const tx = r.result.transaction('kv', 'readwrite')
          tx.objectStore('kv').put({ registro: [], pausaHasta: 0, tanda: '2026-11-30', cola, sinDatos: {} }, 'tiingo')
          tx.oncomplete = () => {
            r.result.close()
            ok()
          }
        }
      }),
    viejos,
  )
  await cargarDatos(page)
  await expect.poll(() => contadores.historial.length).toBe(45)
  await esperarEnvioGuardado(page, 45)
  expect(contadores.historial.filter((t) => t.startsWith('VIEJO'))).toEqual([])
  const propios = [...new Set(P.MOV.map((m) => m.t))]
  expect(contadores.historial.filter((t) => propios.includes(t)).length).toBeGreaterThan(5)
  await abrirAjustes(page, 'historial')
  const he = page.locator('#historial-estado')
  await expect(he).toContainText(/Último envío \(\d\d\/\d\d\/\d{4} \d\d:\d\d\): 45 pedidos: 45 con datos, 0 vacíos, 0 con error\. De tus papeles: \d+ pedidos: \d+ con datos, 0 vacíos, 0 con error\./)
  await expect(he).toContainText(/Pendientes: \d+ pedidos \(\d+ de tus papeles\)/)
  await expect(he).not.toContainText('Último error')
  expect(errores).toEqual([])
})

test('historial: papeles vacíos y con error se ven en la sección Historial', async ({ page }) => {
  const { errores, contadores } = await preparar(page, [], { vacios: ['KO'], errores: { AAPL: 'Tiingo: HTTP 500 — falla de prueba' } })
  await cargarDatos(page)
  await expect.poll(() => contadores.historial.length).toBe(45)
  await esperarEnvioGuardado(page, 45)
  // Una hora después sigue con el resto (y vuelve a intentar AAPL).
  await page.clock.setFixedTime(new Date(HOY.getTime() + 61 * 60_000))
  await page.reload()
  await expect.poll(() => contadores.historial.length).toBeGreaterThan(45)
  await expect.poll(() => contadores.historial.includes('KO') && contadores.historial.includes('AAPL')).toBe(true)
  await abrirAjustes(page, 'historial')
  const he = page.locator('#historial-estado')
  await expect(he).toContainText('Tiingo no devolvió cierres de: KO')
  await expect(he).toContainText(/Último error de Tiingo \(.*\): AAPL: Tiingo: HTTP 500 — falla de prueba/)
  await expect(he).toContainText(/Último envío .*\d+ con error/)
  // KO (vacío) y AAPL (error) no cuentan como completos.
  const total = new Set([...P.MOV.map((m) => m.t).filter((t) => P.CAT[t]), 'SPY']).size
  await expect(he).toContainText(`: ${total - 2} de ${total} papeles.`)
  // El error figura una sola vez.
  expect((await he.innerText()).split('falla de prueba').length).toBe(2)
  await captura(page, 'historial-diagnostico', false)
  expect(errores).toEqual([])
})

test('cambios de ratio: split con acreditación demorada y cambio del CEDEAR sin split, sin saltos en la evolución', async ({ page }) => {
  // SPLT: split 25:1 en EE.UU. el 9/3/2026 (cierre sin ajustar 4.000 → 160)
  // y los CEDEARs acreditados el 23/3 (64 → 1.600); ratio 25:1, sin cambio.
  // RATC: el CEDEAR pasa de 10:1 a 20:1 el 15/5/2026 (50 → 100), sin split; la acción sigue a 300.
  // Valor real en todas las fechas: 64 ÷ 25 × 4.000 + 50 ÷ 10 × 300 = 10.240 + 1.500.
  const { errores } = await preparar(page, [], {
    precios: { SPLT: (d) => (d < '2026-03-09' ? 4000 : 160), RATC: () => 300 },
    splits: { SPLT: [['2026-03-09', 25]] },
  })
  const mov = [
    [...TITULOS_MOV],
    ['01/08/2025', 1300, 'RATC', 300 * 1300 / 10, 50, 0, 'Compra', ''],
    ['12/11/2025', 1450, 'SPLT', 4000 * 1450 / 25, 64, 0, 'Compra', ''],
    ['23/03/2026', '', 'SPLT', 0, 1536, 0, 'Compra', ''],
    ['15/05/2026', '', 'RATC', 0, 50, 0, 'Compra', ''],
  ]
  const cat = [[...TITULOS_CAT], ['SPLT', 'Papel con split', '25:1', 'Consumo', 'United States'], ['RATC', 'Papel con cambio de ratio', '20:1', 'Tecnología', 'United States']]
  await cargarDatos(page, planillaDe(mov, cat))
  // Primera descarga (53 pedidos): sigue una hora después.
  await page.waitForTimeout(500)
  await page.clock.setFixedTime(new Date(HOY.getTime() + 61 * 60_000))
  await page.reload()
  await abrirAjustes(page, 'historial')
  await expect(page.locator('#historial-estado')).not.toContainText('Pendientes')
  await expect(page.locator('#historial-estado')).toContainText('3 de 3 papeles')
  // Ajustes › Cambios de ratio lista los dos cambios.
  await page.click('[data-pag="historial"] [data-atras]')
  await expect(page.locator('#fila-ratios')).toHaveText('2 cambios')
  await page.click('[data-ir="ratios"]')
  const filas = page.locator('#tabla-ratios tr')
  await expect(filas).toHaveCount(3)
  await expect(filas.nth(1)).toHaveText(['RATC', '15/05/2026', '50 → 100', '10', '20', 'ninguno', 'Cambio de ratio del CEDEAR, sin split en EE.UU.'].join(''))
  await expect(filas.nth(2)).toHaveText(['SPLT', '23/03/2026', '64 → 1.600', '25', '25', '09/03/2026 (25:1)', 'Split 25:1 en EE.UU.; acreditado 14 días después.'].join(''))
  await expect(page.locator('#ratios-avisos')).toBeEmpty()
  await page.locator('#tabla-ratios').scrollIntoViewIfNeeded()
  await captura(page, '10-cambios-de-ratio', false)
  await page.click('#sheet [data-cerrar]:visible')
  // Resultado por período, por mes: el valor no salta en ningún mes.
  await page.click('#pestanas [data-pestana="analisis"]')
  await page.click('#cierre-seg [data-v="m"]')
  const valores = await page.locator('#tabla-cierres tr td:nth-child(2)').allInnerTexts()
  const meses = await page.locator('#tabla-cierres tr td:nth-child(1)').allInnerTexts()
  expect(valores.length).toBeGreaterThan(14)
  expect(valores.slice(-2)).toEqual(['u$s 1.500,00', 'u$s 1.500,00'])
  // Desde noviembre de 2025 (las dos compras hechas), siempre 11.740.
  const desdeNoviembre = valores.slice(0, meses.findIndex((m) => m === 'nov 2025') + 1)
  expect(desdeNoviembre.length).toBeGreaterThan(12)
  for (const v of desdeNoviembre) expect(v).toBe('u$s 11.740,00')
  expect(errores).toEqual([])
})

test('detalle: deslizar pasa al papel anterior o siguiente, en el orden de la lista', async ({ page }, info) => {
  test.skip(info.project.name !== 'android', 'gesto táctil: solo en el teléfono')
  const { errores } = await preparar(page)
  await cargarDatos(page)
  const cdp = await page.context().newCDPSession(page)
  const ancho = page.viewportSize()!.width
  const deslizar = async (x0: number, y0: number, x1: number, y1: number) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] })
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 6, y: y0 + ((y1 - y0) * i) / 6 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(250)
  }
  const izquierda = () => deslizar(ancho * 0.75, 400, ancho * 0.25, 410)
  const derecha = () => deslizar(ancho * 0.25, 400, ancho * 0.75, 410)
  const abierto = page.locator('#hoja-dinamica .sh .tk')
  const lista = () => page.locator('#lista-papeles .card').evaluateAll((cs) => cs.map((c) => c.getAttribute('data-ticker')!))

  await page.click('#orden [data-orden="az"]')
  const az = await lista()
  await page.click(`#lista-papeles .card[data-ticker="${az[0]}"]`)
  await expect(page.locator('#ov')).toHaveClass(/open/)
  await page.waitForTimeout(300)
  await expect(abierto).toHaveText(az[0])
  // En el primero, hacia el anterior no hace nada (no da la vuelta).
  await derecha()
  await expect(abierto).toHaveText(az[0])
  await izquierda()
  await expect(abierto).toHaveText(az[1])
  await expect(page.locator('#hoja-dinamica')).toHaveClass(/entra-der/)
  // Empezado en un borde (gesto «atrás» de Android): nada, de ningún lado.
  await deslizar(ancho - 10, 400, ancho * 0.3, 410)
  await expect(abierto).toHaveText(az[1])
  await deslizar(10, 400, ancho * 0.7, 410)
  await expect(abierto).toHaveText(az[1])
  await derecha()
  await expect(abierto).toHaveText(az[0])
  await expect(page.locator('#hoja-dinamica')).toHaveClass(/entra-izq/)
  // Desplazamiento vertical: nada.
  await deslizar(ancho / 2, 600, ancho / 2 + 30, 200)
  await expect(abierto).toHaveText(az[0])
  // Sobre el gráfico se mueve la línea, no cambia de papel.
  const grafico = page.locator('#hoja-dinamica .ch-detalle')
  await grafico.scrollIntoViewIfNeeded()
  const caja = (await grafico.boundingBox())!
  const lectura = page.locator('#hoja-dinamica .readout')
  const antes = await lectura.innerText()
  await deslizar(caja.x + caja.width * 0.8, caja.y + caja.height / 2, caja.x + caja.width * 0.3, caja.y + caja.height / 2)
  await expect(abierto).toHaveText(az[0])
  await expect(lectura).not.toHaveText(antes)
  // «Atrás» cierra la ventana aunque se haya pasado de papel.
  await page.goBack()
  await expect(page.locator('#ov')).not.toHaveClass(/open/)

  // En el último, hacia el siguiente no hace nada.
  await page.click(`#lista-papeles .card[data-ticker="${az[az.length - 1]}"]`)
  await page.waitForTimeout(300)
  await izquierda()
  await expect(abierto).toHaveText(az[az.length - 1])
  await page.goBack()

  // Orden Tamaño: el siguiente es el segundo de esa lista.
  await page.click('#orden [data-orden="tamano"]')
  const tam = await lista()
  expect(tam).not.toEqual(az)
  await page.click(`#lista-papeles .card[data-ticker="${tam[0]}"]`)
  await page.waitForTimeout(300)
  await izquierda()
  await expect(abierto).toHaveText(tam[1])
  await page.waitForTimeout(60)
  await captura(page, '11-detalle-deslizar', false)
  expect(errores).toEqual([])
})

test('detalle: al deslizar se mantiene la altura (o queda abajo del todo); desde la lista empieza arriba', async ({ page }, info) => {
  test.skip(info.project.name !== 'android', 'gesto táctil: solo en el teléfono')
  const { errores } = await preparar(page)
  await cargarDatos(page)
  const cdp = await page.context().newCDPSession(page)
  const { width: ancho, height: alto } = page.viewportSize()!
  const deslizarEn = async (y: number) => {
    const [x0, x1] = [ancho * 0.75, ancho * 0.25]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] })
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 6, y }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(250)
  }
  const sheet = page.locator('#sheet')
  const scroll = () => sheet.evaluate((e) => e.scrollTop)
  const maximo = () => sheet.evaluate((e) => e.scrollHeight - e.clientHeight)
  const abierto = page.locator('#hoja-dinamica .sh .tk')
  const grafico = page.locator('#hoja-dinamica .ch-detalle')

  await page.click('#orden [data-orden="az"]')
  const az = await page.locator('#lista-papeles .card').evaluateAll((cs) => cs.map((c) => c.getAttribute('data-ticker')!))
  await page.click(`#lista-papeles .card[data-ticker="${az[0]}"]`)
  await page.waitForTimeout(300)

  // Mirando el gráfico: al pasar al siguiente, se ve su gráfico.
  await sheet.evaluate((e) => {
    const g = e.querySelector<HTMLElement>('.ch-detalle')!
    e.scrollTop = g.getBoundingClientRect().top - e.getBoundingClientRect().top + e.scrollTop - 150
  })
  const antes = await scroll()
  expect(antes).toBeGreaterThan(0)
  const caja = (await grafico.boundingBox())!
  // Fuera del gráfico: por encima de él.
  await deslizarEn(caja.y - 60)
  await expect(abierto).toHaveText(az[1])
  expect(await scroll()).toBe(antes)
  const nueva = (await grafico.boundingBox())!
  expect(nueva.y).toBeGreaterThanOrEqual(0)
  expect(nueva.y + nueva.height).toBeLessThanOrEqual(alto)

  // Abajo del todo, papel por papel: misma altura o, si el nuevo es más corto, abajo del todo.
  let masCorto = 0
  let igualOMasLargo = 0
  for (let i = 1; i < az.length - 1; i++) {
    await expect(abierto).toHaveText(az[i])
    await sheet.evaluate((e) => (e.scrollTop = e.scrollHeight))
    const previo = await scroll()
    // Una altura fuera del gráfico (sobre el gráfico no cambia de papel).
    const g = (await grafico.boundingBox())!
    await deslizarEn([alto * 0.5, alto * 0.25, alto * 0.85].find((y) => y < g.y - 10 || y > g.y + g.height + 10)!)
    await expect(abierto).toHaveText(az[i + 1])
    const max = await maximo()
    expect(await scroll()).toBe(Math.min(previo, max))
    if (max < previo) masCorto++
    else igualOMasLargo++
  }
  expect(masCorto).toBeGreaterThan(0)
  expect(igualOMasLargo).toBeGreaterThan(0)

  // Desde la lista, siempre arriba.
  await page.goBack()
  await expect(page.locator('#ov')).not.toHaveClass(/open/)
  await page.click(`#lista-papeles .card[data-ticker="${az[2]}"]`)
  await page.waitForTimeout(300)
  await expect(abierto).toHaveText(az[2])
  expect(await scroll()).toBe(0)
  expect(errores).toEqual([])
})
