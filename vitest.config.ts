import { defineConfig } from 'vitest/config'

// Las pruebas unitarias usan la MISMA versión de fflate que la app en el
// navegador (fflate/browser), no la de Node. Para eso read-excel-file se
// procesa con Vite (inline) y se le aplica el alias.
export default defineConfig({
  resolve: {
    alias: [{ find: /^fflate$/, replacement: 'fflate/browser' }],
  },
  test: {
    include: ['tests/*.test.ts'],
    server: { deps: { inline: ['read-excel-file'] } },
  },
})
