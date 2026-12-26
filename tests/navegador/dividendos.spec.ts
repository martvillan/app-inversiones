// Gráficos de columnas de la pestaña Dividendos (especificación, 6.3), con datos inventados.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { planillaDe, TITULOS_CAT, TITULOS_MOV } from '../generar'
import { abrirAjustes, captura, cargarDatos, preparar } from './ayudantes'

// KO cobra de 2022 a 2026 (salvo 2023); XOM, el que más cobró, se vendió en 2025; T se compró en 2025.
const compra = (f: string, t: string, usd: number, q = 10) => [f, 1000, t, (usd * 1000) / q, q, 0, 'Compra', '']
const div = (f: string, t: string, usd: string) => [f, '', t, '', '', '', 'Dividendo', usd]
const MOV = [
  [...TITULOS_MOV],
  compra('05/01/2022', 'KO', 1000),
  compra('10/01/2022', 'XOM', 2000),
  div('01/04/2022', 'KO', '10'),
  div('01/06/2022', 'XOM', '60'),
  compra('01/02/2024', 'KO', 500),
  div('01/04/2024', 'KO', '15'),
  div('01/06/2024', 'XOM', '70,5'),
  compra('03/02/2025', 'T', 300),
  div('01/04/2025', 'KO', '20'),
  ['01/08/2025', 1300, 'XOM', 300_000, 10, 0, 'Venta', ''],
  div('01/09/2025', 'T', '4,25'),
  div('01/04/2026', 'KO', '22'),
]
const CAT = [
  [...TITULOS_CAT],
  ['KO', 'Coca-Cola', '5:1', 'Consumo', 'United States'],
  ['XOM', 'Exxon Mobil', '10:1', 'Energía', 'United States'],
  ['T', 'AT&T', '3:1', 'Comunicación', 'United States'],
]
const ANIOS = ['2022', '2023', '2024', '2025', '2026']

async function abrirDividendos(page: Page, mov: (string | number)[][] = MOV) {
  const r = await preparar(page)
  await cargarDatos(page, planillaDe(mov, CAT))
  await page.click('#pestanas [data-pestana="dividendos"]')
  await expect(page.locator('#v-dividendos')).toBeVisible()
  return r
}

/** Zona de las columnas dentro de cada gráfico: 58 px de margen a la izquierda y, a la derecha, 66 con línea u 8 sin ella. */
const GRAFICOS = [
  { svg: '#d-barras', lectura: '#d-lectura', columnas: ['XOM', 'KO', 'T'], derecha: 8 },
  { svg: '#d-anios', lectura: '#d-anios-lectura', columnas: ANIOS, derecha: 66 },
  { svg: '#d-papel-anio', lectura: '#d-papel-anio-lectura', columnas: ANIOS, derecha: 66 },
]
type Grafico = (typeof GRAFICOS)[number]
async function posicion(page: Page, g: Grafico, columna: string) {
  await page.locator(g.svg).evaluate((s) => s.scrollIntoView({ block: 'center' }))
  const c = (await page.locator(g.svg).boundingBox())!
  const ancho = (c.width - 58 - g.derecha) / g.columnas.length
  return { x: c.x + 58 + ancho * (g.columnas.indexOf(columna) + 0.5), y: c.y + c.height * 0.4 }
}
async function tocar(page: Page, g: Grafico, columna: string) {
  const p = await posicion(page, g, columna)
  if (test.info().project.name === 'android') await page.touchscreen.tap(p.x, p.y)
  else await page.mouse.click(p.x, p.y)
}
const tocarAfuera = (page: Page, g: Grafico) => page.locator(g.svg).locator('xpath=..').locator('.ptitle').click()
/** Columnas a pleno: todas sin selección; si no, solo la elegida. */
const plenas = (page: Page, g: Grafico) => page.locator(g.svg).evaluate((s) => [...new Set([...s.querySelectorAll('[data-columna]')].filter((r) => r.getAttribute('opacity') === '1').map((r) => r.getAttribute('data-columna')))])
const renglones = (l: Locator) => l.locator('.kv').evaluateAll((ks) => ks.map((k) => [...k.children].map((c) => c.textContent)))

test('Dividendos: orden de las tarjetas, datos de los dos gráficos y coincidencia con la tabla', async ({ page }) => {
  const { errores } = await abrirDividendos(page)
  const titulos = () => page.locator('#v-dividendos .ptitle:visible').allInnerTexts()
  await expect(page.locator('#anios button')).toHaveText(['Todos los años', '2022', '2024', '2025', '2026'])
  expect(await titulos()).toEqual(['Acumulado por papel', 'Total por año', 'Por año', 'Por papel', 'Por papel y año', 'Por año (u$s)'])
  await expect(page.locator('#calendario .mv')).toHaveCount(4)
  await expect(page.locator('#d-anios .invertido')).toHaveCount(1)
  await expect(page.locator('#d-papel-anio .invertido')).toHaveCount(1)

  // Sin selección: totales, los de la última fila de la tabla.
  const fila = async (sel: string) => (await page.locator(`#tabla-div-anios ${sel} td`).allInnerTexts()).slice(1)
  const todos = await fila('tr.totales') // 2026, 2025, 2024, 2022, Total
  const [, A, B] = GRAFICOS
  await expect(page.locator(A.lectura).locator('> b')).toHaveText('Todos los años')
  expect(await renglones(page.locator(A.lectura))).toEqual([['Dividendos', todos[4]], ['Invertido hoy', 'u$s 1.800,00'], ['Rendimiento 12 meses', '1,2%']])
  // Lista «Por año»: monto y rendimiento, como «Dividendos por año» del detalle.
  await expect(page.locator('#calendario .mv')).toHaveText(['2022u$s 70,00 · 2,3%', '2024u$s 85,50 · 2,4%', '2025u$s 24,25 · 1,3%', '2026u$s 22,00 · 1,2%'])
  // Año por año, en los dos gráficos.
  const comprobar = async (g: Grafico, celdas: string[], invertido: string[], rendimiento?: string[]) => {
    for (const [i, y] of ANIOS.entries()) {
      await tocar(page, g, y)
      await expect(page.locator(g.lectura).locator('> b')).toHaveText(y)
      const k = ['2026', '2025', '2024', '2022'].indexOf(y)
      expect(await renglones(page.locator(g.lectura))).toEqual([['Dividendos', k < 0 ? '—' : celdas[k]], [y === '2026' ? 'Invertido hoy' : 'Invertido al 31/12', invertido[i]], ...(rendimiento ? [['Rendimiento', rendimiento[i]]] : [])])
    }
    await tocarAfuera(page, g)
  }
  await comprobar(A, todos, ['u$s 3.000,00', 'u$s 3.000,00', 'u$s 3.500,00', 'u$s 1.800,00', 'u$s 1.800,00'], ['2,3%', '—', '2,4%', '1,3%', '1,2%'])
  // Abre con el que más cobró: XOM, vendido (la línea baja a cero).
  await expect(page.locator('#div-papel')).toContainText('Exxon Mobil')
  await comprobar(B, await fila('tr[data-ticker="XOM"]'), ['u$s 2.000,00', 'u$s 2.000,00', 'u$s 2.000,00', 'u$s 0,00', 'u$s 0,00'])
  await captura(page, 'graficos-todos')

  await expect(page.locator('#v-dividendos')).not.toContainText('en curso')

  // Con un año elegido arriba: calendario como siempre, sin «Total por año»; «Por papel y año», completo.
  await page.click('#anios [data-anio="2025"]')
  expect(await titulos()).toEqual(['Acumulado por papel', 'Calendario 2025', 'Por papel', 'Por papel y año', 'Por año (u$s)'])
  await expect(page.locator('#calendario .mo')).toHaveCount(12)
  expect(await renglones(page.locator(B.lectura))).toEqual([['Dividendos', 'u$s 130,50'], ['Invertido hoy', 'u$s 0,00']])
  await captura(page, 'graficos-2025')
  expect(errores).toEqual([])
})

test('Dividendos: elegir y quitar una columna, sin que salte el alto', async ({ page }) => {
  const { errores } = await abrirDividendos(page)
  for (const g of GRAFICOS) {
    const [a, b] = [g.columnas[0], g.columnas[2]]
    const lectura = page.locator(g.lectura)
    const alto = () => lectura.evaluate((e) => e.closest('.panel')!.getBoundingClientRect().height)
    const sinSeleccion = await lectura.innerText()
    const h0 = await alto()
    await tocar(page, g, a)
    expect(await plenas(page, g)).toEqual([a])
    await expect(lectura).not.toHaveText(sinSeleccion)
    expect(await alto()).toBe(h0)
    await tocar(page, g, b)
    expect(await plenas(page, g)).toEqual([b])
    await tocar(page, g, b) // la misma: vuelve al total
    expect((await plenas(page, g)).length).toBeGreaterThan(1)
    expect(await lectura.innerText()).toBe(sinSeleccion)
    await tocar(page, g, a)
    await tocarAfuera(page, g)
    expect((await plenas(page, g)).length).toBeGreaterThan(1)
    expect(await lectura.innerText()).toBe(sinSeleccion)
    expect(await alto()).toBe(h0)
  }
  // «Acumulado por papel» sin selección: nada debajo; el total, solo arriba.
  await expect(page.locator('#d-lectura')).toBeEmpty()
  await expect(page.locator('#d-total')).toHaveText('Total u$s 201,75')
  await tocar(page, GRAFICOS[0], 'KO')
  // La empresa y su total, sin cada cobro; el alto reservado es el de esa lectura (dos renglones).
  await expect(page.locator('#d-lectura')).toHaveText('Coca-Colau$s 67,00')
  const alto = await page.locator('#d-lectura').evaluate((e) => [e.getBoundingClientRect().height, 2 * parseFloat(getComputedStyle(e).lineHeight)])
  expect(Math.abs(alto[0] - alto[1])).toBeLessThanOrEqual(2)
  // Elegir en un gráfico quita la selección de otro.
  await tocar(page, GRAFICOS[1], '2024')
  await expect(page.locator('#d-lectura')).toBeEmpty()
  expect(errores).toEqual([])
})

test('Dividendos: cambiar entre u$s y $ no quita la selección', async ({ page }) => {
  const { errores } = await abrirDividendos(page)
  const tabla = await page.locator('#tabla-div-anios').innerText()
  for (const g of GRAFICOS) {
    const columna = g.columnas[2]
    const lectura = page.locator(g.lectura)
    const total = await lectura.innerText()
    await tocar(page, g, columna)
    const enDolares = await lectura.innerText()
    expect(enDolares).toContain('u$s ')
    await page.click('#moneda [data-moneda="ARS"]')
    expect(await plenas(page, g)).toEqual([columna])
    const enPesos = await lectura.innerText()
    expect(enPesos).not.toContain('u$s')
    expect(enPesos).toMatch(/\$ [\d.]+/)
    expect(enPesos.split('\n')[0]).toBe(enDolares.split('\n')[0]) // la misma columna
    expect(await page.locator('#tabla-div-anios').innerText()).toBe(tabla) // la tabla, en dólares
    if (g === GRAFICOS[1]) await captura(page, 'graficos-pesos', false)
    await page.click('#moneda [data-moneda="USD"]')
    expect(await plenas(page, g)).toEqual([columna])
    expect(await lectura.innerText()).toBe(enDolares)
    // Cualquier otro lugar afuera sí la quita.
    await tocarAfuera(page, g)
    expect(await lectura.innerText()).toBe(total)
  }
  expect(errores).toEqual([])
})

test('Dividendos: los rendimientos no cambian al pasar a $; «Acumulado por papel» del año elegido', async ({ page }) => {
  const { errores } = await abrirDividendos(page)
  const porcentajes = async () => [
    ...(await page.locator('#d-anios-lectura .kv b').last().allInnerTexts()),
    ...(await page.locator('#calendario .mv small').allInnerTexts()),
  ].map((t) => t.replace('·', '').trim())
  const total = await porcentajes()
  expect(total).toEqual(['1,2%', '2,3%', '2,4%', '1,3%', '1,2%'])
  await page.click('#moneda [data-moneda="ARS"]')
  await expect(page.locator('#calendario .mv b').first()).toHaveText(/^\$ /)
  expect(await porcentajes()).toEqual(total)
  await tocar(page, GRAFICOS[1], '2025')
  expect((await porcentajes())[0]).toBe('1,3%')
  await page.click('#moneda [data-moneda="USD"]')
  expect((await porcentajes())[0]).toBe('1,3%')
  // Con un año arriba, el total de ese año.
  await page.click('#anios [data-anio="2024"]')
  await tocar(page, { ...GRAFICOS[0], columnas: ['XOM', 'KO'] }, 'KO')
  await expect(page.locator('#d-lectura')).toHaveText('Coca-Colau$s 15,00')
  expect(errores).toEqual([])
})

test('Dividendos: arrastrar de costado deja elegida la última columna; desplazar no elige ni quita', async ({ page }, info) => {
  const { errores } = await abrirDividendos(page)
  const tactil = info.project.name === 'android'
  const cdp = await page.context().newCDPSession(page)
  const arrastrar = async (x0: number, y0: number, x1: number, y1: number) => {
    const paso = (i: number) => ({ x: x0 + ((x1 - x0) * i) / 8, y: y0 + ((y1 - y0) * i) / 8 })
    if (tactil) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [paso(0)] })
      for (let i = 1; i <= 8; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [paso(i)] })
        await page.waitForTimeout(16) // a la velocidad de un dedo: Chromium descarta el toque que sigue a un arrastre instantáneo
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await page.mouse.move(x0, y0)
      await page.mouse.down()
      for (let i = 1; i <= 8; i++) await page.mouse.move(paso(i).x, paso(i).y)
      await page.mouse.up()
    }
    await page.waitForTimeout(400) // un clic demorado tampoco la quita
  }
  for (const g of GRAFICOS) {
    const [a, b, c] = g.columnas
    let p = await posicion(page, g, a)
    const q = await posicion(page, g, c)
    await arrastrar(p.x, p.y, q.x, q.y + 5)
    expect(await plenas(page, g)).toEqual([c])
    // Con una ya elegida, arrastrar y soltar sobre otra: queda la última.
    const r = await posicion(page, g, b)
    await arrastrar(q.x, q.y, r.x, r.y)
    expect(await plenas(page, g)).toEqual(b === '2023' ? [] : [b]) // 2023 no tiene columna
    await expect(page.locator(g.lectura)).not.toBeEmpty()
    // Soltar fuera del gráfico (más arriba): tampoco la quita.
    const caja = (await page.locator(g.svg).boundingBox())!
    await arrastrar(q.x, caja.y + 12, p.x, caja.y - 12)
    expect(await plenas(page, g)).toEqual([a])
    // El toque siguiente funciona normal: la misma, vuelve al total.
    await tocar(page, g, a)
    expect((await plenas(page, g)).length).toBeGreaterThan(1)

    // Desplazar la pantalla empezando sobre una columna: no elige ni quita.
    p = await posicion(page, g, a)
    const antes = await page.evaluate(() => scrollY)
    await arrastrar(p.x, p.y, p.x + 4, p.y - 120)
    if (tactil) expect(await page.evaluate(() => scrollY)).not.toBe(antes)
    expect((await plenas(page, g)).length).toBeGreaterThan(1)
    await tocar(page, g, c)
    p = await posicion(page, g, a)
    await arrastrar(p.x, p.y, p.x + 4, p.y - 120)
    expect(await plenas(page, g)).toEqual([c])
    // Tampoco si el desplazamiento empieza fuera del gráfico.
    if (tactil) {
      await page.locator(g.svg).evaluate((s) => s.scrollIntoView({ block: 'center' }))
      const l = (await page.locator(g.lectura).boundingBox())!
      await arrastrar(l.x + 60, l.y + 10, l.x + 60, l.y - 110)
      expect(await plenas(page, g)).toEqual([c])
    }
    await tocarAfuera(page, g)
  }
  expect(errores).toEqual([])
})

test('Dividendos: ventana para elegir el papel', async ({ page }) => {
  const { errores } = await abrirDividendos(page)
  const cerrada = () => expect(page.locator('.ov.show')).toHaveCount(0)
  const filas = page.locator('#papeles-dividendos .card')
  await page.click('#div-papel')
  // De mayor a menor total, también los vendidos (XOM), con ticker, empresa y total.
  await expect(filas).toHaveText(['XOMExxon Mobilu$s 130,50', 'KOCoca-Colau$s 67,00', 'TAT&Tu$s 4,25'])
  await expect(page.locator('#papeles-dividendos .card.on')).toHaveAttribute('data-ticker', 'XOM')
  await page.waitForTimeout(300)
  await captura(page, 'graficos-papel', false)
  // «Atrás» cierra solo la ventana.
  await page.goBack()
  await cerrada()
  await expect(page.locator('#v-dividendos')).toBeVisible()
  await expect(page.locator('#div-papel')).toContainText('Exxon Mobil')
  // Tocar un papel lo elige y cierra, sin dejar una entrada en el historial.
  await page.click('#div-papel')
  await page.click('#papeles-dividendos [data-ticker="T"]')
  await cerrada()
  expect(await page.evaluate(() => history.state)).toBeNull()
  await expect(page.locator('#div-papel')).toContainText('AT&T')
  const lectura = page.locator('#d-papel-anio-lectura')
  expect(await renglones(lectura)).toEqual([['Dividendos', 'u$s 4,25'], ['Invertido hoy', 'u$s 300,00']])
  // Los mismos años; la línea empieza en 2025, el año de la compra.
  await expect(page.locator('#d-papel-anio circle')).toHaveCount(2)
  await tocar(page, GRAFICOS[2], '2024')
  expect(await renglones(lectura)).toEqual([['Dividendos', '—'], ['Invertido al 31/12', '—']])
  // Se mantiene al cambiar de pestaña; al abrir la app vuelve el que más cobró.
  await page.click('#pestanas [data-pestana="cartera"]')
  await page.click('#pestanas [data-pestana="dividendos"]')
  await expect(page.locator('#div-papel')).toContainText('AT&T')
  await page.reload()
  await expect(page.locator('#div-papel')).toContainText('Exxon Mobil')
  expect(errores).toEqual([])
})

test('Dividendos: sin ningún dividendo, «Sin datos»', async ({ page }) => {
  const { errores } = await abrirDividendos(page, MOV.filter((m) => m[6] !== 'Dividendo'))
  for (const g of GRAFICOS) await expect(page.locator(g.svg)).toHaveText('Sin datos')
  await expect(page.locator('#div-papel')).toBeHidden()
  await expect(page.locator('#div-anios-vacio')).toBeVisible()
  await page.locator('#d-anios').click()
  expect(errores).toEqual([])
})

for (const tema of ['oscuro', 'oled'])
  test(`Dividendos: los gráficos entran en la pantalla (${tema})`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('cedears-prefs', JSON.stringify({ tema: t })), tema)
    const { errores } = await abrirDividendos(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    // Las marcas de las dos escalas entran enteras.
    for (const g of GRAFICOS)
      expect(await page.locator(g.svg).evaluate((s) => [...s.querySelectorAll('text')].every((t) => t.getBoundingClientRect().left >= s.getBoundingClientRect().left && t.getBoundingClientRect().right <= s.getBoundingClientRect().right))).toBe(true)
    // El borde de la línea es del color de la tarjeta en cada tema.
    await expect(page.locator('#d-anios polyline.borde')).toHaveCSS('stroke', tema === 'oled' ? 'rgb(14, 14, 17)' : 'rgb(29, 29, 34)')
    await tocar(page, GRAFICOS[1], '2024')
    await captura(page, `graficos-${tema}`)
    expect(errores).toEqual([])
  })

test('Dividendos: ordenar la tabla «Por papel» con los encabezados', async ({ page }) => {
  // Montos grandes en pesos, para comprobar también los anchos.
  const { errores } = await abrirDividendos(page, [...MOV, compra('05/01/2026', 'XOM', 30), div('01/05/2026', 'KO', '980,5'), div('01/06/2026', 'T', '1500')])
  const tickers = () => page.locator('#tabla-div-filas tr').evaluateAll((f) => f.map((x) => x.getAttribute('data-ticker')).join(' '))
  const cab = (c: string) => page.locator(`#tabla-div [data-orden-div="${c}"]`)
  const sentidos = () => page.locator('#tabla-div th').evaluateAll((l) => l.map((x) => x.getAttribute('aria-sort')))
  const anchos = () => page.locator('#tabla-div th').evaluateAll((l) => l.map((x) => Math.round(x.getBoundingClientRect().width * 10)))
  // Total: T 1.504,25, KO 1.047,50, XOM 130,50. 12 meses: XOM no cobró. Rendimiento: T 1500/300, KO 1002,5/1500, XOM «—».
  expect(await tickers()).toBe('KO T XOM')
  expect(await sentidos()).toEqual(['ascending', 'none', 'none', 'none'])
  await expect(cab('papel')).toHaveText('Papel↑')
  const w0 = await anchos()
  const tocarYVer = async (c: string, orden: string, texto: string) => {
    await cab(c).click()
    expect(await tickers()).toBe(orden)
    await expect(cab(c)).toHaveText(texto)
    expect(await anchos()).toEqual(w0)
  }
  await tocarYVer('papel', 'XOM T KO', 'Papel↓')
  await tocarYVer('total', 'T KO XOM', 'Total↓')
  await tocarYVer('total', 'XOM KO T', 'Total↑')
  await tocarYVer('meses', 'T KO XOM', '12 meses↓')
  await tocarYVer('meses', 'XOM KO T', '12 meses↑')
  await tocarYVer('rendimiento', 'T KO XOM', 'Rendimiento↓')
  await tocarYVer('rendimiento', 'KO T XOM', 'Rendimiento↑') // «—» al final también al revés
  await expect(page.locator('#tabla-div-filas tr').last().locator('td').last()).toHaveText('—')
  expect(await sentidos()).toEqual(['none', 'none', 'none', 'ascending'])

  // Se mantiene al cambiar de moneda, de año y al volver a abrir la app.
  await page.click('#moneda [data-moneda="ARS"]')
  await page.click('#anios [data-anio="2025"]')
  expect(await tickers()).toBe('KO T XOM')
  await expect(cab('rendimiento')).toHaveText('Rendimiento↑')
  await page.reload()
  await expect(cab('rendimiento')).toHaveText('Rendimiento↑')
  expect(await tickers()).toBe('KO T XOM')

  // Con el teclado, sin perder el foco; zona táctil de 44 px.
  await cab('total').focus()
  await page.keyboard.press('Enter')
  await expect(cab('total')).toBeFocused()
  expect(await tickers()).toBe('T KO XOM')
  await page.keyboard.press('Space')
  expect(await tickers()).toBe('XOM KO T')
  for (const c of ['papel', 'total', 'meses', 'rendimiento']) expect((await cab(c).boundingBox())!.height).toBeGreaterThanOrEqual(44)

  // En un celular angosto, en $, entra todo y la flecha no pisa el texto ni se corta.
  if (test.info().project.name === 'android') await page.setViewportSize({ width: 360, height: 740 })
  const w1 = await anchos()
  for (const c of ['papel', 'total', 'meses', 'rendimiento']) {
    await cab(c).click()
    expect(await anchos()).toEqual(w1)
    expect(await cab(c).evaluate((b) => b.scrollWidth <= b.clientWidth)).toBe(true)
  }
  const [tabla, lugar] = await page.locator('#tabla-div').evaluate((t) => [t.parentElement!.scrollWidth, t.parentElement!.clientWidth])
  expect(tabla).toBeLessThanOrEqual(lugar)
  await page.locator('#tabla-div').evaluate((t) => t.scrollIntoView({ block: 'center' }))
  await captura(page, 'orden-pesos', false)
  expect(errores).toEqual([])
})

test('tablas: el papel (o la primera columna) a la izquierda y las demás centradas', async ({ page }) => {
  await abrirDividendos(page)
  const alineacion = (id: string) => page.locator(`${id} tr`).last().locator('td').evaluateAll((l) => l.map((c) => getComputedStyle(c).textAlign))
  const espera = async (id: string) => {
    const a = await alineacion(id)
    expect(a.length).toBeGreaterThan(1)
    expect(a).toEqual(a.map((_, i) => (i ? 'center' : 'left')))
  }
  await espera('#tabla-div')
  await espera('#tabla-div-anios')
  await page.click('#pestanas [data-pestana="analisis"]')
  await espera('#tabla-cierres')
  await abrirAjustes(page, 'catalogo')
  await espera('#tabla-catalogo')
  await page.waitForTimeout(300)
  await captura(page, 'tabla-catalogo', false)
  await page.click('[data-pag="catalogo"] [data-atras]')
  await page.click('[data-pag="ajustes"] [data-ir="movimientos"]')
  expect((await alineacion('#tabla-control')).slice(0, 3)).toEqual(['center', 'left', 'center'])
  await page.waitForTimeout(300)
  await captura(page, 'tabla-control', false)
})
