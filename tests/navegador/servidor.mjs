// Servidor estático de dist/ con la misma CSP que public/_headers.
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'

const csp = readFileSync('public/_headers', 'utf8').match(/Content-Security-Policy: (.*)/)[1]
const tipos = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
}
createServer((req, res) => {
  let ruta = new URL(req.url, 'http://x').pathname
  if (ruta === '/') ruta = '/index.html'
  const archivo = join('dist', ruta)
  if (ruta.includes('..') || !existsSync(archivo)) {
    res.writeHead(404)
    return res.end()
  }
  let cuerpo = readFileSync(archivo)
  // Prueba de actualización: con la cookie version-nueva=1 (la pone solo esa
  // prueba), sw.js se entrega con otra versión, como si se hubiera publicado
  // una versión nueva de la app.
  if (ruta === '/sw.js' && /(?:^|;\s*)version-nueva=1/.test(req.headers.cookie ?? ''))
    cuerpo = Buffer.from(String(cuerpo).replace(/const VERSION = "([^"]*)"/, 'const VERSION = "$1-nueva"'))
  res.writeHead(200, { 'Content-Type': tipos[extname(archivo)] ?? 'application/octet-stream', 'Content-Security-Policy': csp })
  res.end(cuerpo)
}).listen(4173)
