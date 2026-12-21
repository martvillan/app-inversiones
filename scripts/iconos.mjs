// Genera los íconos de la PWA a partir del diseño en SVG (public/icono.svg).
// Uso: node scripts/iconos.mjs   (usa el Chromium de Playwright, sin internet)
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const FONDO = '#16161a'
const DIBUJO = `<polyline points="28,88 55,60 72,74 94,40" fill="none"
    stroke="#ececf1" stroke-width="10"
    stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="96" cy="36" r="8" fill="#7f5af0"/>`

// Ícono común: cuadrado con esquinas redondeadas (el diseño tal cual).
const comun = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
  <rect width="120" height="120" rx="26" fill="${FONDO}"/>
  ${DIBUJO}
</svg>
`
// A sangre, sin esquinas: para apple-touch-icon (iOS redondea por su cuenta).
const sangre = (escala) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
  <rect width="120" height="120" fill="${FONDO}"/>
  <g transform="translate(60 60) scale(${escala}) translate(-60 -60)">
  ${DIBUJO}
  </g>
</svg>
`
// Maskable: el dibujo achicado al 80 % para que entre en la zona segura
// (círculo de radio 40 % del ícono): el punto más lejano queda a ~41 de 48.
const maskable = sangre(0.8)

writeFileSync('public/icono.svg', comun)

const salidas = [
  ['public/icono-192.png', comun, 192],
  ['public/icono-512.png', comun, 512],
  ['public/icono-maskable-192.png', maskable, 192],
  ['public/icono-maskable-512.png', maskable, 512],
  ['public/apple-touch-icon.png', sangre(1), 180],
  ['public/favicon-32.png', comun, 32],
]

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
