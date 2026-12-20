# CEDEARs — prueba técnica

App web instalable (PWA) que **lee** una planilla `.xlsx` local con movimientos de
CEDEARs y muestra precios de referencia. Es una prueba técnica: comprueba en Chrome
de Android y de Windows (1) la lectura del archivo local y (2) las fuentes de precios.

- La app **nunca escribe** en el archivo: lo abre con `showOpenFilePicker` y pide
  permiso solo de lectura (`mode: 'read'`).
- En navegadores sin `showOpenFilePicker` (Firefox, etc.) usa un `<input type="file">`:
  el archivo hay que elegirlo en cada lectura, y se muestra la copia guardada de la última.
- Si una lectura falla, muestra un diagnóstico copiable (nombre, tipo, tamaño, fecha de
  modificación, primeros 16 bytes, error y navegador), sin nada del contenido.
- Los datos leídos, el acceso al archivo (handle) y los últimos precios quedan en
  IndexedDB **de este navegador**. No se envían a ningún lado.
- A los servicios de precios solo se les mandan tickers del Catálogo. Nada de la
  planilla (cantidades, montos, fechas) sale del equipo.
- Sin analíticas, sin fuentes ni librerías desde internet. Servicios externos:
  Finnhub (vía la función propia `/api/precios`), DolarApi y data912.

## Planilla

| Hoja | Columnas (fila 1) |
|---|---|
| `Movimientos` | Fecha, Operación (Compra / Venta / Dividendo), Ticker, Cantidad, Monto ARS, Comisión ARS, CCL, Moneda (ARS / USD), Monto USD |
| `Catálogo` | Ticker (de EE.UU.), Empresa, Sector, País, Ratio |

Ejemplos con datos **inventados**: `ejemplo/cartera-ejemplo.xlsx` y
`ejemplo/cartera-ejemplo-con-errores.xlsx` (generados con `scripts/ejemplo.py`), y
`ejemplo/google-sheets-android.xlsx` (editada con Google Sheets para Android).

## Estructura

```
index.html, src/          app (Vite + TypeScript)
  planilla.ts             validación (funciones puras, con pruebas)
  xlsx.ts                 lectura con read-excel-file (y respaldo si no puede descomprimir)
  zip.ts                  lector de zip de respaldo (descompresor nativo del navegador, CRC)
  archivo.ts              File System Access API, <input type="file"> + IndexedDB
  diagnostico.ts          diagnóstico de lecturas fallidas (sin contenido)
  precios.ts              Finnhub (/api/precios), data912, DolarApi
  actualizacion.ts        service worker y aviso de versión nueva
  sw-template.js          service worker (se completa en el build)
functions/api/precios.ts  Cloudflare Pages Function (clave en secreto FINNHUB_KEY)
public/                   manifest, íconos, _headers (CSP)
tests/                    pruebas (Vitest)
```

## Comandos

- `npm ci` — instala dependencias (versiones fijas en `package-lock.json`).
- `npm test` — pruebas unitarias (Vitest; usan la versión de navegador de fflate).
- `npm run test:navegador` — compila y prueba la app real en Chromium (Playwright),
  en escritorio y con emulación de Android. Si Chromium no está en la ruta de
  Playwright, indicarla con `CHROMIUM_PATH`.
- `npm run build` — compila a `dist/` (lo que publica Cloudflare Pages).

Cloudflare Pages: comando de build `npm run build`, directorio de salida `dist`.
La carpeta `functions/` la detecta Cloudflare automáticamente.
