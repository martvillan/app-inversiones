import { defineConfig, type Plugin } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const fechaCompilacion = new Date().toISOString()

// Genera dist/sw.js a partir de src/sw-template.js con la lista de archivos
// del build y una versión que cambia si cambia cualquier archivo.
function serviceWorker(): Plugin {
  let dirSalida = 'dist'
  return {
    name: 'generar-service-worker',
    apply: 'build',
    configResolved(config) {
      dirSalida = config.build.outDir
    },
    closeBundle() {
      const excluir = new Set(['sw.js', '_headers', '_redirects', '_routes.json'])
      const archivos: string[] = []
      const recorrer = (dir: string) => {
        for (const nombre of readdirSync(dir)) {
          const ruta = join(dir, nombre)
          if (statSync(ruta).isDirectory()) recorrer(ruta)
          else {
            const rel = relative(dirSalida, ruta).split(sep).join('/')
            if (!excluir.has(rel)) archivos.push(rel)
          }
        }
      }
      recorrer(dirSalida)
      archivos.sort()
      const hash = createHash('sha256')
      for (const a of archivos) {
        hash.update(a)
        hash.update(readFileSync(join(dirSalida, a)))
      }
      const version = hash.digest('hex').slice(0, 12)
      const plantilla = readFileSync('src/sw-template.js', 'utf8')
      const sw = plantilla
        .replace('__VERSION__', JSON.stringify(version))
        .replace('__ARCHIVOS__', JSON.stringify(['./', ...archivos.filter((a) => a !== 'index.html')]))
      writeFileSync(join(dirSalida, 'sw.js'), sw)
    },
  }
}

export default defineConfig({
  base: './',
  define: {
    __FECHA_COMPILACION__: JSON.stringify(fechaCompilacion),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  plugins: [serviceWorker()],
})
