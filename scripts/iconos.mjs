// Genera los íconos de la PWA a partir del diseño (scripts/icono-dibujo.mjs).
// Uso: node scripts/iconos.mjs            (usa el Chromium de Playwright, sin internet)
//      node scripts/iconos.mjs --vistas   (además, vistas recortadas en círculo en docs/iconos/)
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { ESCALA_COMUN, ESCALA_MASKABLE, svgComun, svgSangre } from './icono-dibujo.mjs'

const comun = svgComun()
const maskable = svgSangre(ESCALA_MASKABLE)

writeFileSync('public/icono.svg', comun)

const salidas = [
  ['public/icono-192.png', comun, 192],
  ['public/icono-512.png', comun, 512],
  ['public/icono-maskable-192.png', maskable, 192],
  ['public/icono-maskable-512.png', maskable, 512],
  ['public/apple-touch-icon.png', svgSangre(ESCALA_COMUN), 180],
  ['public/favicon-32.png', comun, 32],
]

// Vistas para revisar el recorte redondo:
// - maskable como lo muestra Android: solo el círculo central de 72 de 108 dp
//   (radio 40 de 120), agrandado a todo el ícono;
// - común recortado por el círculo inscripto (radio 60).
// «antes» es el diseño anterior: común sin achicar y maskable al 80 %,
// ambos centrados en (60, 60).
const recorte = (svg, r) =>
  svg
    .replace('viewBox="0 0 120 120"', `viewBox="${60 - r} ${60 - r} ${2 * r} ${2 * r}"`)
    .replace('>', `><defs><clipPath id="c"><circle cx="60" cy="60" r="${r}"/></clipPath></defs><g clip-path="url(#c)">`)
    .replace(/<\/svg>\s*$/, '</g></svg>')
if (process.argv.includes('--vistas')) {
  mkdirSync('docs/iconos', { recursive: true })
  salidas.push(
    ['docs/iconos/maskable-antes.png', recorte(svgSangre(0.8, [60, 60]), 40), 192],
    ['docs/iconos/maskable-despues.png', recorte(maskable, 40), 192],
    ['docs/iconos/comun-antes.png', recorte(svgComun(1, [60, 60]), 60), 192],
    ['docs/iconos/comun-despues.png', recorte(comun, 60), 192],
  )
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage()
for (const [ruta, svg, lado] of salidas) {
  await pagina.setViewportSize({ width: lado, height: lado })
  await pagina.setContent(
    `<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${lado}" height="${lado}" `)}</body></html>`,
  )
  writeFileSync(ruta, await pagina.locator('svg').screenshot({ omitBackground: true }))
}
await navegador.close()
console.log('ok')
