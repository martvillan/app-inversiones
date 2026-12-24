# CEDEARs · Especificación

App personal para seguir una cartera de CEDEARs. Reemplaza la planilla de Google Sheets. Solo CEDEARs.

Referencia visual y de cálculo: `docs/prototipo.html` (datos inventados). Si algo de este documento y el prototipo no coinciden, manda este documento.

## 1. Principios

- **Solo lectura.** La app lee una planilla `.xlsx` que edita el usuario y nunca escribe en ella.
  - Única escritura, temporal: el botón «Probar escritura de archivos» (sección 7, Configuración) escribe solo en un archivo de prueba aparte que el usuario crea o elige, con texto inventado. Rechaza la planilla y cualquier `.xlsx`.
- **Privacidad.** Repo privado. Sin analíticas, sin cuentas de usuario, sin servidor propio de datos. Las operaciones del usuario no salen del dispositivo. A los servicios externos solo se les piden precios por ticker, nunca cantidades ni montos.
- **Claves.** `FINNHUB_KEY` y `TIINGO_KEY` viven como secretos de Cloudflare Pages (Production y Preview). Nunca en el código, el repo, el navegador ni el chat.
- **Sin dependencias externas en tiempo de ejecución** aparte de las fuentes de la sección 4. Librerías instaladas con npm e incluidas en el build. Nada desde CDN.
- **Textos.** Es una app, no un tutorial: solo etiquetas y datos, sin explicaciones en pantalla. Porcentajes sin espacio antes del signo (`2,3%`). Números con formato argentino (`1.234,56`).

## 2. Plataforma

- Vite + TypeScript, compilado a `dist/`, Cloudflare Pages (como las otras apps).
- Instalable, con service worker y aviso de versión nueva (como las otras apps).
- **Actualizaciones sin pérdida de datos:** una versión nueva solo reemplaza los archivos de la app (el service worker borra únicamente sus copias anteriores de esos archivos). Lo guardado en el navegador se conserva: archivo elegido, copia de la planilla, precios, historial de Tiingo, cola de pedidos pendientes, CCL histórico y preferencias.
  - IndexedDB nunca se borra al cambiar de versión: una versión nueva de la base solo agrega almacenes.
  - El estado de Tiingo guardado por una versión anterior se completa con los valores iniciales en los campos que no tenía, sin perder la cola ni el registro de pedidos.
- Navegadores: los de la familia Chrome (Vivaldi, Chrome, Edge) recuerdan el archivo; en los demás se elige el archivo cada vez (ya resuelto en la prueba técnica).
- Celular primero; en pantallas de 900 px o más, dos columnas.

## 3. Planilla

Un archivo `.xlsx` con dos hojas: la planilla real del usuario, que no se cambia (la app se adapta a ella). Lectura, permisos, copia guardada y diagnóstico: se mantiene lo que ya funciona en la prueba técnica.

- **Cada hoja se reconoce por sus títulos, no por su nombre.**
  - La fila de títulos no tiene que ser la 1: es la que más títulos reconocidos tiene entre las primeras 10 filas de la hoja (si dos empatan, la de más arriba).
  - Los datos empiezan en la fila siguiente. Lo que haya arriba de los títulos se ignora.
  - Para movimientos y para catálogo se elige la hoja que tiene más títulos de los esperados (al menos 3).
  - Los errores muestran siempre el número de fila real de la planilla.
- Los títulos se comparan sin tildes, sin distinguir mayúsculas y con espacios simples ("Operacion", "OPERACIÓN" y "Operación" valen igual).
- El orden de las columnas no importa. Las columnas desconocidas se ignoran.
- Si falta un título, se informa con el nombre real de la hoja. Si ninguna hoja tiene los títulos, se informa cuáles se buscaron.
- **El orden de las filas no importa** (se pueden cargar, por ejemplo, dividendos viejos al final). Antes de calcular, los movimientos se ordenan por fecha y, dentro del mismo día, por número de fila.
- Las fórmulas se leen por su valor calculado, el que el programa guardó en el archivo.
- **Fechas:** fecha real de la planilla o texto día/mes/año.
- **Números:** celdas numéricas o texto con "$", puntos de miles y coma decimal (por ejemplo, "$ 1.234,56").
- **Archivo con restos al final:** algunas apps de Android guardan la versión nueva encima de la anterior sin acortar el archivo. Si la nueva es más corta, al final quedan bytes de la anterior, con su índice viejo, y el lector común no puede descomprimirlo.
  - El lector de respaldo busca todas las marcas de fin de zip y usa la primera, empezando por el final, cuyo índice se lee entero (encabezados, tamaños y CRC correctos).
  - Avisa cuántos bytes sobran.
- **Reintento:** si la lectura con el archivo guardado falla, se vuelve a pedir el archivo y se reintenta una vez a los 2 segundos (por si Syncthing lo estaba reemplazando).
- **Diagnóstico de lectura** (sin datos de la planilla):
  - nombre, tamaño, fecha de modificación, bytes leídos, primeros y últimos bytes, SHA-256 y error;
  - marcas de fin de zip encontradas, cuál se puede usar y bytes sobrantes;
  - por cada entrada del zip: nombre interno, compresión, si usa descriptor de datos, tamaños comprimido y sin comprimir, posición, si entra en el archivo y resultado, con la primera que falla destacada.
  - Va plegado, bajo un renglón «Diagnóstico» que se toca para abrirlo. Se abre solo únicamente si la lectura falló. Si se leyó con el lector de respaldo, el aviso naranja (por ejemplo, el de restos al final) queda a la vista y el diagnóstico, plegado.
- Los errores dicen hoja, fila, columna (letra y título real) y motivo. Las filas con error no entran en los cálculos; el resto se muestra igual.

### 3.1 Catálogo

| Columna | Contenido |
|---|---|
| Ticker | El de EE.UU. Une las dos hojas. Obligatorio y sin repetir. |
| Name | Empresa. |
| Industry | Sector. Texto libre. |
| Location | País, en inglés o en español (por ejemplo, United States o Estados Unidos), sin distinguir mayúsculas ni tildes. Los ETF llevan su propio país (por ejemplo, Brasil para un ETF de Brasil). |
| Ratio | CEDEARs por acción, siempre el vigente, mayor que 0. Formato "700:1": se toma el número antes de ":". |

- **Ratio:** también se acepta un número solo.
- Si Google Sheets guardó "700:1" como hora o duración (700:01:00), se recupera el 700 a partir de las horas, sin los minutos.
- **País no reconocido:** si el país de un papel de Movimientos no está en la tabla de países (`src/paises.ts`: los del mapa mundial más lugares frecuentes sin dibujo, como Hong Kong, Singapore, Bermuda o Cayman Islands), la ventana del archivo avisa «País no reconocido: X (papeles: …)» y el ícono del archivo muestra el punto. No impide nada: el papel se cuenta igual y en la lista del mapa aparece con punto gris.

### 3.2 Movimientos

| Columna | Contenido |
|---|---|
| Fecha | Día/mes/año. |
| CCL | El de ese día. |
| Ticker | Debe existir en el Catálogo. |
| Precio | Precio de cada CEDEAR en pesos. Monto ARS = Precio × Cantidad. |
| Cantidad | CEDEARs. |
| Comision | En pesos (puede ser una fórmula). Vacía = 0. |
| Operación | Compra, Venta o Dividendo. |
| Dividendo USD | Dividendos (siempre se cobran en dólares). |

- **Compra y Venta** usan las mismas columnas:
  - Cantidad mayor que 0;
  - Precio obligatorio, 0 o más (mayor que 0 en una Venta);
  - Comision 0 o más;
  - CCL mayor que 0.
- **Cambio de ratio:** se carga como Compra con Precio 0 y la cantidad de CEDEARs recibidos. El CCL puede faltar (solo hace falta si hay comisión, para pasarla a dólares). El usuario actualiza el ratio en el Catálogo.
- **Dividendos:** se cobran siempre en dólares. La fila Dividendo usa solo Fecha, Ticker y Dividendo USD (mayor que 0); las demás columnas se ignoran.
- **Filas que se ignoran sin error** (el usuario arrastra "Compra" y las fórmulas hasta abajo):
  - sin Ticker o sin Cantidad, aunque tengan Operación, comisión o fórmulas;
  - un Dividendo sin Ticker o sin Dividendo USD.
- **Una fila con Ticker y Cantidad** pero sin Operación, o con otra operación, es un error.
- **Títulos repetidos:** si un título esperado aparece dos veces en la fila de títulos, es un error que indica las columnas (por ejemplo, «Columnas repetidas: Ticker (C y I).») y esa hoja no se lee. Los títulos desconocidos repetidos se ignoran.
- **Control de movimientos**, en la ventana del archivo: una lista de cada fila de la hoja con número de fila real, ticker, cantidad leída y si se usó o se descartó, con el motivo.
  - Sin montos. Los motivos nombran columnas, nunca valores: sin Cantidad, sin Ticker, Dividendo sin Dividendo USD, error en una columna o el papel tiene un error en el Catálogo.
  - Las filas sin Ticker ni Cantidad (por ejemplo, las que tienen «Compra» arrastrado) se agrupan por rango e indican «ignorada».

### 3.3 Relleno (hoja opcional)

- Una hoja con el título «Relleno» en una columna (dentro de sus primeras 10 filas; sin tildes y sin distinguir mayúsculas), que no sea la de movimientos ni la de catálogo.
- Un ticker de EE.UU. por fila, desde la fila siguiente. Se ignoran los vacíos y los repetidos.
- Un valor que no parece un ticker es un error con hoja, fila y columna, y se ignora.
- Si la hoja no existe o no tiene tickers, se usa la lista fija (sección 4).

## 4. Fuentes de datos

Todas las consultas con clave pasan por la Pages Function del proyecto (solo desde el propio sitio, con caché). Si una fuente falla, la app muestra los últimos datos guardados con su fecha.

| Dato | Fuente | Respaldo |
|---|---|---|
| CCL de hoy | DolarApi, contado con liqui, venta | Mediana del CCL de data912 |
| CCL de fechas pasadas | ArgentinaDatos, contado con liqui, venta (toda la historia en un pedido, sin clave) | Interpolación entre los CCL de los movimientos y el de hoy |
| Precio de hoy (u$s) | Finnhub `/quote` | data912 `/live/usa_stocks` |
| Cierres diarios pasados (u$s) | Tiingo, precios diarios | — |
| Dividendos de SPY | Tiingo, campo de dividendo en efectivo de los precios diarios | — |
| Splits en EE.UU. | Tiingo, campo de factor de split de los precios diarios | — |

- **Historial (Tiingo):** se guarda en IndexedDB. Un pedido por ticker. Respetar los límites del plan gratis (50 pedidos por hora, 1.000 por día); la app se pone un tope propio más bajo (45 por hora, 900 por día) y, si Tiingo responde 429, espera a la hora siguiente.
  - **Primera descarga:** cierres de todos los tickers (Movimientos, SPY y relleno) desde la primera operación hasta el último cierre de mes. Se completa de a poco cada vez que se abre la app, respetando el límite por hora; mientras tanto se muestra lo que ya haya.
  - **Sin actualización diaria.** Una vez por mes, después de cada cierre de mes, se piden los cierres que falten de todos los tickers (Movimientos, SPY y relleno), en una sola tanda.
  - **Splits:** cada respuesta trae también los splits del rango (fecha y factor). El historial guardado por una versión anterior, sin splits, cuenta como no descargado y se vuelve a pedir completo una vez.
  - **Compra a cero posterior a lo descargado:** ese papel se pide hasta ayer sin esperar a la tanda mensual (con relleno, como un papel nuevo), para conocer el split que la explica.
  - **Operación con fecha nueva:** solo se pide SPY (su cierre de ese día y sus dividendos). El precio del papel no hace falta: el costo sale de la planilla.
  - **La cola se alinea con la lista actual en cada vuelta:**
    - se sacan los pedidos de tickers que ya no están (otro archivo, una versión anterior que pedía el catálogo entero, relleno cambiado);
    - se agrega lo que falte para que cada ticker tenga cierres desde la operación más vieja hasta el cierre de la tanda (un papel nuevo, una operación más vieja cargada después).
  - **Un papel propio nunca se pide solo:** fuera de la tanda mensual, si se agregan papeles de Movimientos, se suman pedidos de relleno hasta que haya al menos tantos como propios (mínimo 5). Primero, relleno al que también le falte historial; si no alcanza, relleno ya descargado vuelto a pedir con un rango corto (el último mes). Todo en orden aleatorio.
  - **Diagnóstico en la sección Historial** (ventana del archivo, sin montos):
    - «Cierres hasta …: X de N papeles»: cuenta solo los papeles con el rango completo y al menos un cierre;
    - pendientes, con cuántos son de tus papeles;
    - último envío: pedidos, con datos, vacíos (respuesta sin cierres) y con error, en total y de tus papeles;
    - papeles que Tiingo devolvió sin cierres;
    - último error de Tiingo, con fecha y hora.
  - Los tickers se piden en orden aleatorio, mezclados con los de relleno.
- **Qué tickers se piden:** los papeles que aparecen en Movimientos (incluidos los ya vendidos y los que solo tienen dividendos), SPY y el relleno. El resto del Catálogo (por ejemplo, bonos o acciones argentinas que nunca se operaron) no se consulta.
- **Relleno**, para que las fuentes no puedan deducir la cartera; no se muestra en Cartera, Análisis ni Dividendos:
  - sale de la hoja «Relleno» de la planilla (sección 3.3) o, si no existe o está vacía, de una lista fija de 50 acciones y ETF populares de EE.UU.;
  - los tickers de relleno que coinciden con papeles de Movimientos (y SPY) no cuentan como relleno;
  - la ventana del archivo muestra cuántos se usaron, de dónde salieron (hoja «Relleno» o lista fija) y la lista de esos tickers, de la A a la Z.
  - Con menos papeles en el Catálogo consultado, la cobertura depende del relleno: conviene que tenga bastantes tickers.
- **Límite de Finnhub (60 consultas por minuto):** los precios se piden de a 40. Los tickers que Finnhub no responde por el límite usan data912 mientras tanto y se vuelven a pedir una vez, un minuto después, también en orden aleatorio.
- **CCL de fechas pasadas (ArgentinaDatos):** se pide como máximo una vez por día, cuando faltan fechas. Solo se piden fechas: nada de la cartera.
- **Precio de un día sin mercado:** se usa el último cierre anterior.

## 5. Cálculos

Todo en dólares. Cada operación se pasa a dólares con su propio CCL.

### 5.1 Por papel

- **Costo de una compra** = (Monto ARS + Comision) ÷ CCL.
- **Costo de lo que se tiene:** suma de compras; una venta descuenta la parte proporcional (costo promedio).
- **Resultado de una venta** = (Monto ARS − Comision) ÷ CCL − costo proporcional. Va al resultado de la cartera, no al del papel.
- **Acciones** = CEDEARs ÷ ratio.
- **Valor** = acciones × precio de hoy.
- **Precio del CEDEAR (ARS)** = precio de hoy ÷ ratio × CCL de hoy.
- **Precio promedio (u$s por acción)** = costo ÷ acciones.
- **Resultado del papel** = valor − costo + dividendos del papel. El % es sobre el costo. (En Análisis, los dividendos cuentan solo con la tilde «Con dividendos».)
- **Rendimiento por dividendos** = dividendos de los últimos 12 meses ÷ costo.
- **Fechas pasadas, en unidades de hoy** (evolución, cierres mensuales, resultado por período y la comparación contra SPY):
  - **Cantidades:** cuando hay un cambio de ratio (compra con monto 0 y tenencia previa), el ratio anterior = ratio actual × cantidad antes ÷ cantidad después. Así la tenencia de antes queda expresada en CEDEARs de hoy.
  - **Precios:** el cierre de Tiingo de una fecha pasada se divide por el producto de los splits en EE.UU. posteriores a esa fecha (solo splits, no dividendos). Así queda expresado en acciones de hoy.
  - Con las dos cosas, el valor de la tenencia no salta ni con el split ni con la acreditación de los CEDEARs nuevos, sea cual sea el papel.
  - **Entre el split en EE.UU. y la compra a cero** (la acreditación puede demorar días): la tenencia se valúa como si los CEDEARs nuevos ya estuvieran acreditados desde el split. Lo que se tiene en dólares no cambió; solo cambió la unidad.
  - **Cambio de ratio del CEDEAR sin split en EE.UU.:** no hay ajuste de precio; solo cambia el ratio.
  - **Sin los splits todavía** (historial guardado por una versión anterior, mientras se vuelve a descargar): un papel con compra a cero figura «Sin datos» en las fechas anteriores a su último cambio, en vez de un valor posiblemente equivocado. La ventana del archivo lo avisa.
- **Cambios de ratio** (ventana del archivo, sin montos): por cada papel de Movimientos con compra a cero y tenencia previa, una fila con ticker, fecha de la compra a cero, CEDEARs antes → después, ratio viejo calculado (= ratio nuevo × antes ÷ después × split), ratio nuevo (el del Catálogo, o el que sigue si hubo varios), split de Tiingo asociado (el más cercano dentro de ±60 días, con fecha y factor; «ninguno» o «sin datos todavía») y una nota:
  - «Split X:1 en EE.UU.; acreditado N días después»;
  - «Cambio de ratio del CEDEAR, sin split en EE.UU.»;
  - si el split y los CEDEARs no se multiplicaron por lo mismo, que también cambió el ratio del CEDEAR.
  - Además, cada split de Tiingo con tenencia y sin compra a cero cerca: «split … sin compra a cero: ¿falta cargar los CEDEARs recibidos?».

### 5.2 Cartera

- **Resultado** = resultado de los papeles actuales + resultado de las ventas + dividendos. El % es sobre el total comprado.
- Cartera incluye siempre los dividendos (en el total, en cada papel y en su comparación contra SPY). La tilde «Con dividendos» está solo en los filtros de Análisis y cambia solo los resultados de Análisis.
- **Papel en cartera sin precio de hoy:** queda fuera de los totales con su valor y su costo actual (lo invertido en lo que todavía se tiene), así no aparece una pérdida falsa.
  - Valor de la cartera y Cartera suman los demás papeles.
  - Lo ya realizado de ese papel (ventas y dividendos cobrados) cuenta igual.
  - El % es sobre el total comprado menos el costo actual de los papeles sin precio.
  - Se avisa qué papeles faltan. Solo si ninguno tiene precio, los totales dicen «Sin datos».
  - Rige solo para Cartera; Análisis no cambia.

### 5.3 Contra SPY

- **SPY equivalentes de una compra** = Monto ARS ÷ CCL ÷ cierre de SPY ese día. Las compras por cambio de ratio suman 0. El cierre y los dividendos de SPY se ajustan por sus splits posteriores, como los demás papeles (sección 5.1).
- **Venta:** se vende la misma proporción de SPY equivalentes, al cierre de SPY de ese día, descontando el mismo % de comisión de la venta real.
- **Dividendos de SPY** = SPY equivalentes en tenencia × dividendo por acción, en cada fecha ex-dividendo (la que informa Tiingo): lo cobra quien tenía SPY equivalentes al empezar ese día. En Cartera cuentan siempre; en Análisis, solo si la tilde está marcada.
- **Resultado SPY:** misma fórmula que la cartera.

### 5.4 Por período (mes o año)

- **Resultado** = valor al cierre − valor al cierre anterior − compras del período + ventas del período (+ dividendos del período, si la tilde de Análisis está marcada).
- **%** = resultado ÷ (valor al cierre anterior + compras del período).
- Igual para SPY.

### 5.5 Pesos

- Valores de hoy: CCL de hoy. Valores de una fecha pasada: CCL de esa fecha (ArgentinaDatos; si no hay dato de ese día, el último anterior; si la fuente falla, la interpolación de la sección 4).

## 6. Pantallas

Barra superior fija: título, CCL de hoy y selector u$s / $. Debajo, tres pestañas.

- **Título:** en el teléfono, solo el ícono de la app (el texto no entra). En pantallas de 700 px o más (computadora), ícono más «Inversiones».

- **Montos:** en u$s, siempre con dos decimales (u$s 12,34), en todas las pantallas, incluidos los dividendos. En pesos, sin decimales ($ 1.235). Los % con un decimal. Un monto menor a medio centavo (en $, a medio peso) se muestra como cero, sin signo y en gris. Las marcas del eje de los gráficos son compactas (u$s 12 k); al tocar el gráfico, los valores van con centavos.

### 6.1 Cartera

- **Panel:** valor de la cartera; Resultado (monto y %, con dividendos); debajo, Cartera, Ventas (tocar Ventas abre la lista de ventas con su resultado) y Dividendos. Sin tilde: Cartera incluye siempre los dividendos.
- **Aviso:** si hay papeles en cartera sin precio, debajo del valor: «Sin precio: X, Y (no incluidos en el total)».
- **Papeles:** solo los actuales. Orden: A-Z (por ticker), Tamaño, Resultado.
  - Cada fila: ticker, empresa, `x,x% cartera`, valor, resultado y %.
  - Un papel sin precio muestra «—» en `% cartera`.
- **Detalle de un papel** (ventana que sube desde abajo), en secciones, un dato por renglón:
  - Posición: CEDEARs, Acciones, Valor.
  - Precios: Precio promedio (u$s), Precio actual (u$s), Precio del CEDEAR ($), Ratio.
  - Resultado y dividendos: Resultado, Dividendos cobrados, Rendimiento por dividendos.
  - Contra SPY: el papel, SPY, Diferencia y gráfico de líneas (papel, SPY e invertido).
  - Movimientos.
  - **Pasar de papel:** deslizar a la izquierda abre el papel siguiente y a la derecha el anterior, en el mismo orden que la lista de Cartera (A-Z, Tamaño o Resultado, el que esté elegido).
    - En el primero y en el último no hace nada (no da la vuelta).
    - Sobre los gráficos, el deslizamiento mueve la línea del gráfico y no cambia de papel.
    - Un gesto que empieza a menos de 32 px del borde de la pantalla no cambia de papel: esa zona queda para el gesto «atrás» de Android. Tampoco cambia un desplazamiento vertical (el recorrido horizontal tiene que ser de al menos 60 px y 1,5 veces el vertical).
    - **Posición:** el papel nuevo queda a la misma altura de desplazamiento (si se estaba mirando el gráfico, se ve el gráfico del nuevo); si es más corto y no llega, queda lo más abajo posible. Al abrir un papel desde la lista, empieza arriba.
    - El papel nuevo entra desde el costado con una transición breve (180 ms; sin animación si el sistema pide reducir el movimiento). Queda en la misma ventana: «Atrás» la cierra.

### 6.2 Análisis

- **Filtros** en un panel que se abre y se cierra; cerrado muestra un resumen. Período (Todo, Este año, 12 meses, 6 meses), Papeles (Todos, Actuales, Vendidos), y Sector, País y Papel con selección múltiple. La tilde «Con dividendos» está solo acá. Los filtros afectan todo lo de la pestaña.
- **Contra SPY:** tu cartera y SPY (monto y %) y Diferencia, para el período y los filtros elegidos.
- **Evolución:** líneas mensuales de tu cartera, SPY e invertido. Tocando el gráfico se ven los valores de cada fecha.
- **Resultado por período:** tabla mensual o anual con valor al cierre, resultado, % y % de SPY. El año y el mes actuales se muestran como los demás (sin «en curso») y se valúan con los precios de hoy.
- **Tortas** por sector y por papel (por papel: los 9 más grandes y «Otros»). Debajo de la lista por papel, «Ver todos» despliega cada papel de Otros con su %, con punto gris.
- **Mapa** por país en un solo violeta (el acento), más intenso cuanto mayor el %: el país más pesado va pleno y ninguno con papeles baja del 25 % de intensidad. Los países sin papeles quedan en gris oscuro. Lista con los %; cada punto tiene el mismo color que su país en el mapa (gris si el país no se reconoce). Los lugares reconocidos sin dibujo en el mapa (por ejemplo, Hong Kong) solo aparecen en la lista.

### 6.3 Dividendos

- Selector: Todos los años o un año.
- **Acumulado por papel:** barras verticales de mayor a menor, un ticker por barra (texto inclinado). Tocando una barra se ve la empresa y el monto.
- **Calendario** del año elegido (tocar un mes muestra lo cobrado) o, con «Todos los años», total por año.
- **Tabla por papel:** total, últimos 12 meses y rendimiento.

## 7. Diseño

- Mismo lenguaje visual que las otras apps: tema oscuro, acento violeta, verde para ganancia y rojo para pérdida.
- Botones y zonas táctiles de al menos 44 px; números alineados; mismas etiquetas en toda la app.
- Gráficos dibujados en SVG dentro de la app. Mapa con una librería libre instalada con npm (el prototipo usa el mapa mundial de jsvectormap, licencia MIT).
- Cuando no hay datos: «Sin datos».
- **Ícono:** cuadrado #16161a con esquinas redondeadas, una línea de evolución clara (#ececf1) y un punto violeta (#7f5af0) al final. Diseño en `scripts/icono-dibujo.mjs`; `scripts/iconos.mjs` genera `public/icono.svg` y los PNG (con `--vistas`, también vistas recortadas en círculo en `docs/iconos/`):
  - el dibujo (línea y punto) se centra por el menor círculo que lo contiene y se achica para que entre completo, con margen, en un recorte redondo;
  - común (192 y 512 px, favicon de 32 px): el dibujo llega a ~44 de 120 desde el centro, dentro del círculo inscripto (60);
  - apple-touch-icon de 180 px: igual, a sangre;
  - maskable para Android (192 y 512 px): fondo #16161a a sangre, sin esquinas; el dibujo llega a ~30 de 120, dentro del círculo central que muestra Android (72 de 108 dp: radio 40 de 120).
- **Nombre de la app** (instalada y título de la página): «Inversiones».
- `theme_color` y `background_color` del manifest: #16161a.
- **Tema** (Configuración, en la ventana del ícono del archivo): Oscuro u OLED.
  - OLED: fondo #000000; tarjetas y paneles apenas más claros (#0e0e11) con los bordes de siempre. Textos, acento, verde, rojo y gráficos no cambian.
  - La elección se guarda en el teléfono (almacenamiento local del navegador) y se aplica antes del primer dibujo al reabrir.
  - La barra de estado de Android toma el color del tema (#16161a u #000000).
- **Probar escritura de archivos** (Configuración, temporal): verifica si el navegador permite que la app escriba un archivo del usuario. Muestra el método usado y el resultado de cada paso (OK o el error exacto); si un paso falla, los siguientes dicen «No se hizo».
  1. **Crear:** pide crear «prueba-escritura.csv» (`showSaveFilePicker`; el usuario elige la carpeta). El archivo queda guardado en el navegador con una clave propia, distinta de la de la planilla.
  2. **Escribir** 1.000 líneas de texto inventado, releer y comparar.
  3. **Escribir encima** 10 líneas, releer y verificar que el contenido y el tamaño sean exactamente esos, sin restos de lo anterior.
  4. **Cerrar y volver a abrir** el archivo con el permiso guardado (se lee de nuevo de IndexedDB, se consulta y, si hace falta, se pide el permiso de escritura) y releer.
  - **Alternativa,** si `showSaveFilePicker` no existe o falla (no si se cancela): el botón «Elegir un archivo existente» abre `showOpenFilePicker` sobre un CSV vacío de prueba que el usuario creó antes, pide permiso de escritura y sigue con los pasos 2 a 4. Rechaza, sin escribir nada:
    - un archivo `.xlsx`;
    - la planilla cargada;
    - un archivo que no esté vacío y no sea de una prueba anterior.

## 8. Pendiente

- Uso en la PC del trabajo: sin definir. Por ahora, celular.
