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
  res.writeHead(200, { 'Content-Type': tipos[extname(archivo)] ?? 'application/octet-stream', 'Content-Security-Policy': csp })
  res.end(readFileSync(archivo))
}).listen(4173)
