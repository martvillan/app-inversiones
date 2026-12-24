# CEDEARs

App web instalable (PWA) para seguir una cartera de CEDEARs. Guarda los datos en
sus propios archivos CSV, en una carpeta que elige el usuario (por ejemplo, la de
Syncthing), y muestra cartera, análisis contra SPY y dividendos. La planilla `.xlsx`
se usa para importar (y, mientras no hay carpeta, como antes). Especificación: `docs/especificacion.md` (fuente de verdad). Referencia
visual y de cálculo: `docs/prototipo.html` (datos inventados).

- La app escribe solo `movimientos.csv`, `catalogo.csv`, `relleno.csv` y
  `ajustes.csv` en la carpeta elegida, y sus copias en `respaldo/` (las últimas 10
  de cada uno), con guardado seguro: comprueba cambios externos, hace la copia,
  escribe, relee y verifica, y restaura si falla. Cada archivo termina con
  `fin;<filas>`. Formato y reglas: secciones 3.4 y 3.5 de la especificación.
- Con la carpeta, los movimientos se cargan, editan y borran en la app (botón
  «+» y Ajustes › Movimientos), con validaciones y el mismo guardado seguro
  (sección 3.6). El catálogo (con cambio de ratio y «Pegar varios»), los sectores
  y el relleno también se editan en la app (sección 3.7).
- **Nunca escribe** en la planilla `.xlsx`: la abre con `showOpenFilePicker` y pide
  permiso solo de lectura. En navegadores sin esa función (Firefox, etc.) usa un
  `<input type="file">` y el archivo hay que elegirlo en cada lectura.
- Si una lectura falla, Ajustes › Diagnóstico muestra un diagnóstico copiable, sin
  nada del contenido.
- Todo queda en IndexedDB **de este navegador**: la planilla leída, el acceso al
  archivo, los precios, el historial de cierres y el CCL de fechas pasadas.
- A los servicios externos solo se les piden precios por ticker (los papeles de
  Movimientos, SPY y el relleno, en orden aleatorio) y fechas. Nunca cantidades ni
  montos.
- Sin analíticas, sin fuentes ni librerías desde internet.

## Fuentes

| Dato | Fuente | Respaldo |
|---|---|---|
| Precio de hoy | Finnhub, vía `/api/precios` (secreto `FINNHUB_KEY`) | data912 |
| CCL de hoy | DolarApi | data912 |
| Cierres diarios y dividendos de SPY | Tiingo, vía `/api/historial` (secreto `TIINGO_KEY`) | — |
| CCL de fechas pasadas | ArgentinaDatos | Interpolación |

Tiingo: primera descarga de a poco (45 tickers por hora como máximo, 900 por día),
después una tanda por mes. Ver la sección 4 de la especificación.

## Planilla

Las hojas se reconocen por sus títulos (la fila de títulos se busca entre las 10
primeras; lo de arriba se ignora), con cualquier nombre; el orden de
columnas y filas no importa y las columnas desconocidas se ignoran. Detalle en la
sección 3 de la especificación.

| Hoja | Títulos |
|---|---|
| Movimientos | Fecha, CCL, Ticker, Precio (por CEDEAR, en pesos), Cantidad, Comision (pesos), Operación (Compra / Venta / Dividendo), Dividendo USD |
| Catálogo | Ticker (de EE.UU.), Name, Ratio ("700:1"), Industry, Location |
| Relleno (opcional) | Relleno: un ticker de EE.UU. por fila. Sin esta hoja, se usa la lista fija de 50 |

Ejemplos con datos **inventados**: `ejemplo/cartera-ejemplo.xlsx` y
`ejemplo/cartera-ejemplo-con-errores.xlsx` (generados con `scripts/ejemplo.py`), y
`ejemplo/google-sheets-android.xlsx` (formato anterior; solo para las pruebas del lector de zip).

## Estructura

```
index.html, src/            app (Vite + TypeScript)
  main.ts                   arranque, lectura del archivo y fuentes
  modelo.ts                 arma los datos de las pantallas
  planilla.ts, xlsx.ts, zip.ts, archivo.ts, diagnostico.ts   lectura del archivo
  datos/                    archivos de la app: csv.ts (formato), tablas.ts (tablas e
                            importación), carpeta.ts (carpeta, guardado seguro, respaldo),
                            movimientos.ts (validación de la carga y archivos que cambian),
                            catalogo.ts (países, sectores, papeles, pegar varios y relleno)
  precios.ts                precios y CCL de hoy
  relleno.ts                tickers de relleno
  fuentes/                  Tiingo (cliente, planificador, historial) y CCL histórico
  calculo/                  recorrido, ratios, cierres y períodos (funciones puras)
  ui/                       pantallas, gráficos SVG, mapa, ventana que sube desde abajo y
                            carga de movimientos (carga.ts), catálogo, sectores y relleno
                            (catalogo.ts) y campos con sugerencias y teclado (sugerencias.ts)
  actualizacion.ts, sw-template.js   service worker y aviso de versión nueva
functions/api/              Pages Functions: precios.ts (Finnhub), historial.ts (Tiingo)
servidor/comun.ts           código común de las funciones (no es una ruta)
public/                     manifest, íconos, _headers (CSP)
tests/                      Vitest; tests/navegador/ con Playwright
```

## Comandos

- `npm ci`: instala dependencias (versiones fijas en `package-lock.json`).
- `npm test`: pruebas unitarias (cálculos contra el prototipo, planificador, fuentes, planilla).
- `npm run test:navegador`: compila y prueba la app en Chromium (escritorio y
  Pixel 7) con las fuentes simuladas.
- `npm run build`: compila a `dist/` (lo que publica Cloudflare Pages).

Cloudflare Pages: comando de build `npm run build`, directorio de salida `dist`.
Secretos `FINNHUB_KEY` y `TIINGO_KEY` en Production y Preview.
