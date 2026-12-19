// Genera los PNG del ícono a partir de public/icono.svg usando Chromium
// vía Playwright (no es dependencia del proyecto; se usó una sola vez).
const { chromium } = require('playwright')
const { readFileSync } = require('node:fs')

;(async () => {
  const svg = readFileSync('public/icono.svg', 'utf8')
  const browser = await chromium.launch()
  for (const tam of [192, 512]) {
    const page = await browser.newPage({ viewport: { width: tam, height: tam } })
    await page.setContent(`<style>html,body{margin:0}</style>${svg.replace('<svg ', `<svg width="${tam}" height="${tam}" `)}`)
    await page.screenshot({ path: `public/icono-${tam}.png`, omitBackground: true })
    await page.close()
  }
  await browser.close()
})()
