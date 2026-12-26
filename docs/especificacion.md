# CEDEARs · Especificación

App personal para seguir una cartera de CEDEARs. Reemplaza la planilla de Google Sheets. Solo CEDEARs.

Referencia visual y de cálculo: `docs/prototipo.html` (datos inventados). Carga, edición y Ajustes: `docs/prototipo-carga.html` (datos inventados; se implementa por etapas). Si algo de este documento y el prototipo no coinciden, manda este documento.

## 1. Principios

- **La app escribe solo en sus archivos, en la carpeta elegida; el Excel solo se lee para importar.** Nunca modifica la planilla `.xlsx`. En la carpeta escribe únicamente sus 4 archivos y sus copias en `respaldo/`; los demás archivos no los lee ni los toca (sección 3.4).
- **Privacidad.** Repo privado. Sin analíticas, sin cuentas de usuario, sin servidor propio de datos. Las operaciones del usuario no salen del dispositivo. A los servicios externos solo se les piden precios por ticker, nunca cantidades ni montos.
- **Claves.** `FINNHUB_KEY` y `TIINGO_KEY` viven como secretos de Cloudflare Pages (Production y Preview). Nunca en el código, el repo, el navegador ni el chat.
- **Sin dependencias externas en tiempo de ejecución** aparte de las fuentes de la sección 4. Librerías instaladas con npm e incluidas en el build. Nada desde CDN.
- **Textos.** Es una app, no un tutorial: solo etiquetas y datos, sin explicaciones en pantalla. Porcentajes sin espacio antes del signo (`2,3%`). Números con formato argentino (`1.234,56`).

## 2. Plataforma

- Vite + TypeScript, compilado a `dist/`, Cloudflare Pages (como las otras apps).
- Instalable, con service worker y aviso de versión nueva (como las otras apps).
- **Actualizaciones sin pérdida de datos:** una versión nueva solo reemplaza los archivos de la app (el service worker borra únicamente sus copias anteriores de esos archivos). Lo guardado en el navegador se conserva: carpeta elegida, copia de la última lectura, precios, historial de Tiingo, cola de pedidos pendientes, CCL histórico y preferencias.
  - IndexedDB nunca se borra al cambiar de versión: una versión nueva de la base solo agrega almacenes.
  - El estado de Tiingo guardado por una versión anterior se completa con los valores iniciales en los campos que no tenía, sin perder la cola ni el registro de pedidos.
- Navegadores: los de la familia Chrome (Vivaldi, Chrome, Edge) eligen y recuerdan la carpeta de datos, con escritura. Los que no permiten elegir carpetas (por ejemplo, Firefox) son solo para mirar (3.9).
- Celular primero; en pantallas de 900 px o más, dos columnas.

## 3. Planilla

De dónde salen los datos: de los archivos de la app en la carpeta de datos (3.4). La planilla `.xlsx` ya no es una fuente de datos: solo se lee para importarla (3.5), y la exportación (3.8) escribe un `.xlsx` nuevo en este mismo formato.

Un archivo `.xlsx` con dos hojas (y la de relleno, opcional): la planilla real del usuario, que no se cambia (la app se adapta a ella). Lectura y diagnóstico: se mantiene lo que ya funciona en la prueba técnica.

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
- **Diagnóstico de lectura** (sin datos de la planilla):
  - nombre, tamaño, fecha de modificación, bytes leídos, primeros y últimos bytes, SHA-256 y error;
  - marcas de fin de zip encontradas, cuál se puede usar y bytes sobrantes;
  - por cada entrada del zip: nombre interno, compresión, si usa descriptor de datos, tamaños comprimido y sin comprimir, posición, si entra en el archivo y resultado, con la primera que falla destacada.
  - Está en Ajustes › Diagnóstico. Cuando hay uno (la lectura falló o usó el lector de respaldo), Ajustes › Importar desde Excel muestra el mensaje (por ejemplo, el aviso naranja de restos al final) y el enlace «Ver diagnóstico».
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
- **País no reconocido:** si el país de un papel de Movimientos no está en la tabla de países (`src/paises.ts`: los del mapa mundial más lugares frecuentes sin dibujo, como Hong Kong, Singapore, Bermuda o Cayman Islands), Ajustes › Carpeta de datos avisa «País no reconocido: X (papeles: …)» y el engranaje y la fila Carpeta de datos muestran el punto. No impide nada: el papel se cuenta igual y en la lista del mapa aparece con punto gris.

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
- **Split o cambio de ratio:** como siempre, una Compra con Precio 0 y la cantidad de CEDEARs recibidos (positiva). También la Operación «Ratio», con Cantidad = CEDEARs recibidos (entero: positivo, 0 o negativo, como en 3.6) y la columna opcional «Ratio nuevo» (la que escribe la exportación, 3.8). El CCL puede faltar (solo hace falta si hay comisión, para pasarla a dólares).
- **Dividendos:** se cobran siempre en dólares. La fila Dividendo usa solo Fecha, Ticker y Dividendo USD (mayor que 0); las demás columnas se ignoran.
- **Filas que se ignoran sin error** (el usuario arrastra "Compra" y las fórmulas hasta abajo):
  - sin Ticker o sin Cantidad, aunque tengan Operación, comisión o fórmulas;
  - un Dividendo sin Ticker o sin Dividendo USD.
- **Una fila con Ticker y Cantidad** pero sin Operación, o con otra operación, es un error.
- **Títulos repetidos:** si un título esperado aparece dos veces en la fila de títulos, es un error que indica las columnas (por ejemplo, «Columnas repetidas: Ticker (C y I).») y esa hoja no se lee. Los títulos desconocidos repetidos se ignoran.
- **Control de movimientos**, en Ajustes › Movimientos: una lista de cada fila de la hoja con número de fila real, ticker, cantidad leída y si se usó o se descartó, con el motivo.
  - Sin montos. Los motivos nombran columnas, nunca valores: sin Cantidad, sin Ticker, Dividendo sin Dividendo USD, error en una columna o el papel tiene un error en el Catálogo.
  - Las filas sin Ticker ni Cantidad (por ejemplo, las que tienen «Compra» arrastrado) se agrupan por rango e indican «ignorada».

### 3.3 Relleno (hoja opcional)

- Una hoja con el título «Relleno» en una columna (dentro de sus primeras 10 filas; sin tildes y sin distinguir mayúsculas), que no sea la de movimientos ni la de catálogo.
- Un ticker de EE.UU. por fila, desde la fila siguiente. Se ignoran los vacíos y los repetidos.
- Un valor que no parece un ticker es un error con hoja, fila y columna, y se ignora.
- Si la hoja no existe o no tiene tickers, se usa la lista fija (sección 4).

### 3.4 Archivos de la app (carpeta de datos)

La app guarda los datos en sus propios archivos, en una carpeta que elige el usuario (por ejemplo, la de Syncthing), con `showDirectoryPicker` y permiso de lectura y escritura.

- **Archivos:** `movimientos.csv`, `catalogo.csv`, `relleno.csv` y `ajustes.csv`. Copias en la subcarpeta `respaldo/`. Ningún otro archivo de la carpeta se lee ni se toca.
- **Formato** (pensado para abrirlos en Excel u Hojas de cálculo en español):
  - UTF-8 con BOM; separador `;`; fin de línea CRLF;
  - decimales con coma y sin separador de miles (`1234,56`), con todos los decimales que tenga el número (ida y vuelta exacta);
  - fechas `dd/mm/aaaa`;
  - textos con `;`, comillas, saltos de línea o espacios en los extremos, entre comillas.
- **Al leer, tolerante:** con o sin BOM; `;` o `,` como separador (según el encabezado); fechas `dd/mm/aaaa`, `d/m/aaaa` o `aaaa-mm-dd`; coma o punto decimal (con los dos, el último es el decimal); UTF-8 o, si no lo es, windows-1252. Las filas vacías se saltean; el orden de las columnas no importa (se reconocen por el encabezado).
- **Columnas:**
  - `movimientos.csv`: `id;fecha;operacion;ticker;cantidad;precio_ars;comision_ars;ccl;dividendo_usd;ratio_nuevo`.
    - `id` empieza con letra (`m0001`), para que Excel no lo convierta en número. Un id repetido es error.
    - `operacion`: Compra, Venta, Dividendo o Ratio. Ratio (split o cambio de ratio): `cantidad` = CEDEARs recibidos, entero positivo, 0 o negativo (reverse split); `ratio_nuevo` el ratio después del cambio (`25:1`); internamente es una compra a cero (precio 0) marcada como cambio de ratio.
  - `catalogo.csv`: `ticker;empresa;sector;pais;ratio` (país en inglés).
  - `relleno.csv`: `ticker`. Si falta el archivo, la lista fija.
  - `ajustes.csv`: `clave;valor`. Por ahora `comision_pct` (0 a 20; inicial 0,8, la de la planilla: precio × cantidad × 0,005 × 1,6). Si falta el archivo, 0,8.
  - Faltan `movimientos.csv` o `catalogo.csv`, o una columna obligatoria: error.
- **Validación por fila:** las mismas reglas de 3.1 y 3.2; los errores dicen archivo, línea y columna y se ven en Ajustes › Carpeta de datos. Las filas con error no cuentan.
- **Línea de control:** cada archivo termina con `fin;<cantidad de filas de datos>`.
  - Al leer: si falta, si la cantidad no coincide o si hay líneas después de ella, aviso con el archivo y el problema (franja de errores, punto del engranaje y Ajustes › Carpeta de datos). Lo que está después de la línea de control se ignora.
  - Caso cubierto: el archivo se abrió y se guardó en otra app que dejó restos de la versión anterior al final (líneas viejas repetidas después de `fin;N`).
  - Un archivo con problemas en su línea de control no se escribe sin confirmación: se ofrece «Restaurar una copia» (Respaldo) o «Guardar lo leído» (lo reescribe sin los restos, con copia antes). Importar encima pide confirmación nombrando el problema.
- **Guardado seguro** (todo cambio en un archivo):
  1. Comprobar que el archivo no cambió desde la última lectura (fecha, tamaño y contenido; o si apareció o se borró). Si cambió (por ejemplo, llegó por Syncthing), no escribe: relee la carpeta y avisa «cambió en otro lado… se cargó la versión de la carpeta: revisala y volvé a intentar». Cuando el cambio toca varios archivos, se comprueban todos antes de escribir el primero.
  2. Copia del archivo actual en `respaldo/<archivo>-aaaammdd-hhmmss.csv`, verificada; quedan las últimas 10 de cada archivo.
  3. Escribir (sin conservar lo anterior), releer y comparar byte por byte.
  4. Si la verificación falla: volver a la versión anterior, verificarla y avisar con el error exacto (bytes escritos y leídos, y la copia usada).
  - Después de guardar, la app relee la carpeta: lo que muestra es lo que quedó escrito.
- **Permiso:** la carpeta se elige una vez y se guarda en el navegador. Al abrir la app, si el navegador pide confirmar (Vivaldi en Android), la franja «Permitir acceso» de siempre lo pide con un solo toque, para la carpeta entera (los 4 archivos y `respaldo/`), nunca uno por archivo. Mientras tanto se muestra la copia guardada de la última lectura.
- **Al abrir la app y al volver a ella:** relee los archivos que cambiaron (fecha o tamaño) y usa la copia guardada de los demás.
- **Respaldo** (Ajustes › Archivos › Respaldo): las copias, de la más nueva a la más vieja, con «Restaurar» (con confirmación; antes se guarda una copia del archivo actual).

### 3.5 Importar desde Excel

Ajustes › Archivos › Importar desde Excel.

- **Origen:** «Elegir Excel» (o la última planilla que leyó una versión anterior de la app, si quedó guardada en el navegador). El Excel se lee con el lector de la planilla (sección 3) y no se modifica; si la lectura falla o usa el lector de respaldo, el mensaje y el enlace «Ver diagnóstico» aparecen acá. También desde la pantalla de inicio («Importar desde Excel»).
- **Resumen antes de importar:** movimientos, cambios de ratio, papeles del catálogo, relleno (de la hoja o lista fija), comisión y las filas que no se importan (fila, ticker y motivo: las mismas que hoy no cuentan en los cálculos).
- **Qué se importa:**
  - los movimientos que usan los cálculos, en el orden de la planilla, con ids `m0001…`;
  - las compras a cero y las filas «Ratio» pasan a «Ratio»: con el «Ratio nuevo» de la planilla si lo tiene; si no, calculado como en 5.1 (el último, el del Catálogo);
  - el catálogo (sin filas sin ticker; si un ticker se repite, el primero; un ratio inválido queda vacío), el relleno y `comision_pct` (la de la carpeta si ya tenía `ajustes.csv`; si no, 0,8).
- **Al tocar Importar:** si no hay carpeta, se elige; se pide el permiso si hace falta; si la carpeta ya tiene datos de la app, se pide confirmación (se reemplazan, con copia antes). Se escriben los 4 archivos con el guardado seguro (movimientos al final), se releen y se verifica que los movimientos que usan los cálculos sean los mismos que con el Excel, en el mismo orden: «Importado y verificado: N movimientos…». Si algo falla a mitad, el aviso dice qué archivos ya se habían guardado.

### 3.6 Cargar y editar movimientos

Solo con la carpeta de datos (con los archivos de la app). En un navegador sin escritura no hay carga (3.9). Diseño: `docs/prototipo-carga.html`.

- **Botón fijo** abajo a la derecha de la pantalla principal, solo con el ícono «+» (para lectores de pantalla: «Cargar movimiento»); no se ve con una ventana abierta. Abre «Cargar movimiento»: Compra, Dividendo o Venta, en ese orden.
- **Split o cambio de ratio:** no está en la carga; se carga desde la ficha del papel en el catálogo (3.7), con su propio formulario «Split o cambio de ratio» (fecha, CEDEARs recibidos y ratio nuevo, con las mismas reglas y avisos). Los ya cargados aparecen en Ajustes › Movimientos (filtro «Split o cambio de ratio») y en la ficha del papel; tocarlos abre ese formulario, para editar o borrar.
- **Campos:**
  - **Papel:** solo del catálogo (los papeles sin errores). Búsqueda por ticker (empieza con) o empresa (contiene), sin distinguir mayúsculas ni tildes; hasta 8 sugerencias. Si no está: «No está en el catálogo» con «Agregar X al catálogo», que abre la ficha de un papel nuevo con ese ticker; al guardarla vuelve a la carga con el papel elegido. Debajo: empresa, ratio y tenencia en esa fecha.
  - **Fecha:** hoy por defecto; no puede ser futura.
  - **Compra y Venta:** cantidad (CEDEARs, entero), precio por CEDEAR en pesos, CCL y comisión en pesos.
    - CCL precargado: el de esa fecha (hoy, el de DolarApi; antes, el histórico de ArgentinaDatos o el interpolado, como en los cálculos). Editable; al escribirlo deja de seguir a la fecha.
    - Comisión: precio × cantidad × el % de Ajustes › Carga, al centavo. Editable; al escribirla deja de calcularse. Se guarda el monto. Vacía = 0.
    - Totales: monto, total con comisión (compra) o neto de comisión (venta) y en dólares.
  - **Dividendo:** el monto cobrado en dólares.
  - **Split o cambio de ratio:** CEDEARs recibidos (entero: positivo si te dieron CEDEARs, 0 si no cambió la cantidad, negativo en un reverse split; el botón «±» cambia el signo, porque los teclados numéricos no siempre tienen «−») y ratio nuevo (se propone el del catálogo; puede ser igual al anterior). Totales: CEDEARs antes → después, ratio viejo → nuevo y el split en EE.UU. que explica el cambio (= después ÷ antes × ratio viejo ÷ ratio nuevo: «split 2:1», «reverse split 1:10» o «sin split»). Los cuatro casos:
    1. split en EE.UU., más CEDEARs y el ratio igual;
    2. cambio de ratio del CEDEAR, más CEDEARs, sin split en EE.UU.;
    3. split en EE.UU. y BYMA cambia el ratio, sin CEDEARs nuevos (0);
    4. reverse split: menos CEDEARs (negativo).
  - Los números se escriben con coma o punto decimal; «1.234» con punto es mil doscientos treinta y cuatro.
- **Validaciones** (al escribir; lo que falta, al tocar Guardar):
  - **Errores** (no se guarda): papel fuera del catálogo, fecha futura, números inválidos, cantidad no entera, precio o CCL no mayores que cero, comisión negativa; una venta que supera la tenencia a esa fecha («Al dd/mm/aaaa tenés N CEDEARs de X: no podés vender más»); un cambio que deja una venta posterior sin tenencia (por ejemplo, bajar o mover una compra, o un reverse split); un split o cambio de ratio sin tenencia en esa fecha; un reverse split que deja la tenencia en cero o negativa («…un reverse split tiene que dejar al menos 1 (te quedarían N)»). Una venta de más que ya venía en los datos no bloquea otros cambios.
  - **Avisos** (se puede guardar): precio a más de 15% del CEDEAR en esa fecha (precio del papel ÷ ratio vigente × CCL, como en la valuación; sin precio, sin aviso); CCL a más de 25% del de esa fecha; posible duplicado (mismo papel, día y operación, y misma cantidad o, en dividendos, el mismo monto). En un split o cambio de ratio: si el split en EE.UU. que resulta (ver los totales) no es n:1 ni 1:n (con 1% de tolerancia), «¿Son correctos los CEDEARs recibidos y el ratio nuevo?».
  - La tenencia en una fecha incluye los movimientos de ese día (sin contar el que se edita).
- **Guardar:** con el guardado seguro (3.4). Si movimientos.csv cambió en la carpeta desde la última lectura, no se guarda: se carga la versión nueva, el formulario queda como estaba y se vuelve a guardar. Si el archivo tiene problemas en su línea de control, pide confirmación. Después de releer, verifica que el movimiento esté igual en el archivo y lo dice en un aviso que desaparece solo («Guardado: Compra KO · 20/12/2026 · 3 CEDEARs · a $ 26.000. Verificado.»).
  - Uno nuevo va al final del archivo, con el id siguiente (`m0001…`); uno editado queda en su lugar. Las demás filas se escriben como se leyeron, también las que tienen errores.
  - **Ratio y catálogo:** si es el último cambio de ratio del papel, el ratio del catálogo pasa a ser el ratio nuevo, en el mismo guardado. Si se borra (o se cambia) el último, el catálogo toma el del cambio anterior; si no queda ninguno, vuelve al ratio anterior (ratio nuevo × CEDEARs antes ÷ CEDEARs después × el split de Tiingo dentro de ±60 días, como en 5.1), solo si el catálogo todavía tenía el de ese cambio.
- **Ajustes › Datos › Movimientos** (con carpeta): búsqueda por papel (ticker o empresa), filtro por operación, cantidad de movimientos; lista de los más nuevos a los más viejos (en el mismo día, el último del archivo primero), de a 100 («Mostrar más»). Cada fila: papel, operación, fecha y, a la derecha, CEDEARs y monto con CCL, el dividendo o el ratio nuevo; las filas con errores, marcadas en rojo con el error. Tocar una abre «Editar movimiento» (con «Borrar», que pide confirmación y no se permite si deja una venta sin tenencia). «Cargar movimiento» al final. En un navegador sin escritura, el control de movimientos (cada fila de `movimientos.csv`, sin montos, usada o descartada).
- **Ajustes › Carga › Comisión:** el % para compras y ventas nuevas (0 a 20; inicial 0,8), en `ajustes.csv`, con el guardado seguro. Cambiarlo no toca los movimientos ya cargados.
- **Teclado del teléfono:** al escribir en un campo con sugerencias (papel, sector, país), la ventana sube y ocupa la parte visible de la pantalla, desde arriba, con el campo arriba de todo, para que la lista de sugerencias se vea entera sobre el teclado. La página declara `interactive-widget=resizes-content` y, además, la ventana sigue el alto visible (`visualViewport`).

### 3.7 Catálogo, sectores y relleno

Solo con la carpeta de datos, con el guardado seguro (3.4): si el archivo cambió en la carpeta no se guarda, se hace una copia en `respaldo/`, se relee y se verifica que quedó con las filas escritas; un aviso lo dice («… Verificado.»). Las filas que no cambian se escriben como se leyeron. En un navegador sin escritura, Catálogo y Relleno solo muestran lo leído.

- **Ajustes › Datos › Catálogo:** búsqueda (ticker, empresa, sector o país; sin distinguir mayúsculas ni tildes), cantidad de papeles y lista A-Z: ticker, empresa · sector · país, ratio y, si tiene movimientos, los CEDEARs de hoy; las filas con errores, en rojo. Tocar una abre su ficha. Al final, «Agregar papel» y «Pegar varios».
- **Ficha del papel:** ticker, empresa, sector, país y ratio (`10` o `10:1`, mayor que 0).
  - **Ticker:** letras, números, punto o guion (hasta 12), en mayúsculas; no puede repetirse. Con movimientos (cualquier fila de `movimientos.csv`), no se cambia.
  - **Sector:** lista con la cantidad de papeles de cada uno y «Agregar «X»» si lo escrito no existe. Mayúsculas y tildes no cuentan como diferencia: «tecnologia» se guarda como el sector existente («Tecnología»). Uno nuevo es aviso.
  - **País:** la lista completa (`src/paises.ts`), con búsqueda en inglés, en español y abreviaturas (USA, EE.UU., UK…); sin búsqueda, los ya usados en el catálogo arriba. Se guarda en inglés. Uno que no se reconoce es error.
  - **Borrar del catálogo:** con confirmación, solo papeles sin movimientos.
  - **Ratio:** en un papel con cambios de ratio, editarlo acá avisa que para un cambio nuevo se usa «Split o cambio de ratio»; acá solo se corrige el del catálogo.
  - **Split o cambio de ratio:** fecha, CEDEARs recibidos (positivo, 0 o negativo) y ratio nuevo, con el resumen antes → después. Guarda el movimiento y actualiza el ratio del catálogo en el mismo guardado, con las reglas y avisos de 3.6. Hace falta tener CEDEARs del papel. Debajo, los cambios de ratio ya cargados del papel. Después de guardar, la ficha se actualiza.
  - Un papel nuevo va al final de `catalogo.csv`; uno editado queda en su lugar.
- **Pegar varios:** un papel por línea (Ticker, Empresa, Sector, País, Ratio), separados por tabulación (copiado de Excel o de Hojas de cálculo), «;» o comas; un encabezado «Ticker…» se ignora. Vista previa por fila: error (faltan columnas, ticker no válido, ya en el catálogo o repetido en lo pegado, país no reconocido, ratio no válido) o aviso (sector nuevo). Se agregan solo las filas sin error, al final, con el país en inglés y el sector con la escritura existente.
- **Ajustes › Datos › Sectores:** cada sector con la cantidad de papeles. Tocar uno permite renombrarlo; con el nombre de otro sector (mayúsculas y tildes no cuentan) se unen en ese. Pide confirmación, guarda una copia de `catalogo.csv` en `respaldo/` y cambia todos sus papeles en un solo guardado.
- **Ajustes › Datos › Relleno:** los tickers de `relleno.csv` (o, si no está o está vacío, la lista fija: el primer cambio crea `relleno.csv` con esa lista y el cambio), cada uno con «×» para quitarlo (con confirmación); los que son papeles de la cartera, con borde punteado (no se usan como relleno). «Agregar uno o pegar varios»: tickers separados por espacios, comas, «;» o líneas; vista previa con error (ticker no válido) o aviso (ya está, o es un papel de la cartera).

### 3.8 Exportar a Excel

Ajustes › Archivos › Exportar a Excel: descarga un `.xlsx` nuevo, `inversiones-aaaa-mm-dd.xlsx`, armado en el teléfono (sin librerías ni servicios). No modifica ningún archivo: ni la carpeta de datos ni el Excel.

- Hojas Movimientos, Catálogo y Relleno, con los títulos que reconoce la importación (sección 3) en la fila 1, congelada:
  - Movimientos: Fecha (fecha de Excel, `dd/mm/yyyy`), CCL, Ticker, Precio, Cantidad, Comision, Operación (Compra, Venta, Dividendo o Ratio), Dividendo USD y Ratio nuevo (solo en Ratio). Las filas con errores no se exportan (el aviso dice cuántas).
  - Catálogo: Ticker, Name, Ratio, Industry, Location (el país en inglés).
  - Relleno: «Relleno» y un ticker por fila.
- Exportar e importar da los mismos datos (los ids se vuelven a numerar).
- Un aviso dice cuántos movimientos, papeles y tickers de relleno se exportaron. También funciona en un navegador sin escritura (solo descarga).

### 3.9 Navegadores sin escritura

Un navegador sin `showDirectoryPicker` (por ejemplo, Firefox) no puede guardar en la carpeta: es solo para mirar. La app no se rompe:

- Franja arriba: «Este navegador es solo para mirar: muestra la última copia guardada y no permite cargar ni editar.»
- Muestra la última copia guardada en ese navegador. Para verla al día, «Elegir archivos de datos» (inicio o Ajustes › Carpeta de datos) lee los archivos de la app que se elijan (`movimientos.csv`, `catalogo.csv`, `relleno.csv`, `ajustes.csv`; los demás se ignoran), sin modificarlos, y guarda la lectura como copia.
- Sin «+», sin editar movimientos, catálogo, sectores, relleno ni comisión, sin importar ni respaldo. Movimientos, Catálogo y Relleno muestran lo leído. Exportar a Excel sí.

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
  - **Diagnóstico en Ajustes › Historial** (sin montos):
    - «Cierres hasta …: X de N papeles»: cuenta solo los papeles con el rango completo y al menos un cierre;
    - pendientes, con cuántos son de tus papeles;
    - último envío: pedidos, con datos, vacíos (respuesta sin cierres) y con error, en total y de tus papeles;
    - papeles que Tiingo devolvió sin cierres;
    - último error de Tiingo, con fecha y hora.
  - Los tickers se piden en orden aleatorio, mezclados con los de relleno.
- **Qué tickers se piden:** los papeles que aparecen en Movimientos (incluidos los ya vendidos y los que solo tienen dividendos), SPY y el relleno. El resto del Catálogo (por ejemplo, bonos o acciones argentinas que nunca se operaron) no se consulta.
- **Relleno**, para que las fuentes no puedan deducir la cartera; no se muestra en Cartera, Análisis ni Dividendos:
  - sale de `relleno.csv` (sección 3.4) o, si no existe o está vacío, de una lista fija de 50 acciones y ETF populares de EE.UU.;
  - los tickers de relleno que coinciden con papeles de Movimientos (y SPY) no cuentan como relleno;
  - Ajustes › Relleno muestra cuántos se usaron y de dónde salieron (`relleno.csv` o lista fija); con la carpeta, la lista editable (3.7); en un navegador sin escritura, la lista de esos tickers, de la A a la Z.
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
  - **Cantidades:** cuando hay un split o cambio de ratio (compra con monto 0 y tenencia previa), el ratio anterior = ratio actual × cantidad antes ÷ cantidad después. Así la tenencia de antes queda expresada en CEDEARs de hoy. Con 0 CEDEARs recibidos el factor es 1 (el catálogo ya tiene el ratio nuevo y el precio se ajusta por el split de Tiingo); con un número negativo (reverse split) el factor es mayor que 1.
  - **Precios:** el cierre de Tiingo de una fecha pasada se divide por el producto de los splits en EE.UU. posteriores a esa fecha (solo splits, no dividendos). Así queda expresado en acciones de hoy.
  - Con las dos cosas, el valor de la tenencia no salta ni con el split ni con la acreditación de los CEDEARs nuevos, sea cual sea el papel.
  - **Entre el split en EE.UU. y la compra a cero** (la acreditación puede demorar días): la tenencia se valúa como si los CEDEARs nuevos ya estuvieran acreditados desde el split. Lo que se tiene en dólares no cambió; solo cambió la unidad.
  - **Cambio de ratio del CEDEAR sin split en EE.UU.:** no hay ajuste de precio; solo cambia el ratio.
  - Los cuatro casos de 3.6 (split con el ratio igual, cambio de ratio sin split, split con 0 CEDEARs, reverse split) tienen pruebas que verifican que el valor y el de SPY no saltan, día por día, en los cierres mensuales y en el resultado contra SPY (`tests/splits.test.ts`).
  - **Sin los splits todavía** (historial guardado por una versión anterior, mientras se vuelve a descargar): un papel con compra a cero figura «Sin datos» en las fechas anteriores a su último cambio, en vez de un valor posiblemente equivocado. Ajustes › Cambios de ratio lo avisa.
- **Cambios de ratio** (Ajustes › Cambios de ratio, sin montos): por cada papel de Movimientos con compra a cero y tenencia previa, una fila con ticker, fecha de la compra a cero, CEDEARs antes → después, ratio viejo calculado (= ratio nuevo × antes ÷ después × split), ratio nuevo (el del Catálogo, o el que sigue si hubo varios), split de Tiingo asociado (el más cercano dentro de ±60 días, con fecha y factor; «ninguno» o «sin datos todavía») y una nota:
  - «Split X:1 en EE.UU.; acreditado N días después» (o «Reverse split 1:X…»);
  - con 0 CEDEARs: «Split X:1 en EE.UU.; BYMA cambió el ratio y no se acreditaron CEDEARs…» (o «Sin split en EE.UU. y sin CEDEARs recibidos.»);
  - «Cambio de ratio del CEDEAR, sin split en EE.UU.»;
  - si el split y los CEDEARs no se multiplicaron por lo mismo, que también cambió el ratio del CEDEAR.
  - Además, cada split de Tiingo con tenencia y sin «Split o cambio de ratio» (ni compra a cero) cerca: «split … sin «Split o cambio de ratio» cargado (ni compra a cero): ¿falta cargarlo?». Un «Split o cambio de ratio» con 0 CEDEARs cuenta: no da este aviso.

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
- **Dividendos por año** (6.3): cada dividendo, con el CCL de su fecha; «Invertido», con el CCL del 31/12 de cada año y, en el año en curso, el de hoy.

## 6. Pantallas

Barra superior fija: título, CCL de hoy y selector u$s / $. Debajo, tres pestañas.

- **Título:** en el teléfono, solo el ícono de la app (el texto no entra). En pantallas de 700 px o más (computadora), ícono más «Inversiones».

- **Ajustes** (engranaje arriba a la derecha; diseño en `docs/prototipo-carga.html`): una ventana con niveles.
  - Encabezado de cada nivel: «‹» para volver (no en el primero), título y ✕ para cerrar todo. «Atrás» de Android vuelve un nivel; desde el primero, cierra. Cada nivel es una entrada del historial del navegador. Al volver, el nivel anterior queda a la altura en que estaba.
  - Primer nivel, por grupos, con un resumen en cada fila:
    - **Datos:** Movimientos (con carpeta: lista para buscar, cargar, editar y borrar, 3.6; sin escritura: control de movimientos), Catálogo (con carpeta: buscar, agregar, editar, borrar y pegar varios, 3.7; sin escritura, los papeles leídos, A-Z, con empresa, sector, país y ratio; los que tienen error, en rojo), Sectores (con carpeta, 3.7) y Relleno (con carpeta, editable, 3.7);
    - **Carga:** Comisión % (3.6);
    - **Archivos:** Carpeta de datos (carpeta, permiso, cada archivo con filas, fecha y problemas, elegir otra o volver a leer, errores y avisos de los archivos; sin escritura, los archivos elegidos y «Elegir archivos de datos»), Respaldo (solo con carpeta), Importar desde Excel (no sin escritura) y Exportar a Excel (3.8);
    - **Apariencia:** Tema;
    - **Fuentes:** Precios de hoy, Historial y Cambios de ratio;
    - **App:** Diagnóstico, Versión y datos de la compilación.
  - **Avisos:** el punto del engranaje sigue (naranja; rojo si los archivos tienen errores o no se pudieron leer) y también aparece en la fila correspondiente (Carpeta de datos, Precios de hoy, Historial o Cambios de ratio). «Ver» en la franja de errores abre Ajustes › Carpeta de datos; «‹» vuelve a Ajustes.
  - **Inicio** (sin datos): «Elegir carpeta de datos» (si ya tiene los archivos de la app, por ejemplo desde otro teléfono, los lee) e «Importar desde Excel». En un navegador sin escritura, solo «Elegir archivos de datos» (3.9).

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
  - Dividendos por año (solo si cobró alguno): por cada año, el total cobrado (u$s) y el rendimiento = dividendos de ese año ÷ costo de la posición al 31/12 de ese año (en el actual, el costo de hoy); «—» si al cierre del año no tenía el papel. Los años más recientes arriba.
  - Contra SPY: el papel, SPY, Diferencia y gráfico de líneas (papel, SPY e invertido).
  - Movimientos (un split o cambio de ratio, como «Split o cambio de ratio», con los CEDEARs recibidos con su signo).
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
- **Mapa** por país en un solo violeta, más claro cuanto menor el %: el país con mayor % va en #7a5cdb y los de menor %, hacia #c4b7f2. Los países sin papeles quedan en gris oscuro. Lista con los %; cada punto tiene el mismo color que su país en el mapa (gris si el país no se reconoce). Los lugares reconocidos sin dibujo en el mapa (por ejemplo, Hong Kong) solo aparecen en la lista, con la misma escala.
  - Escala logarítmica, para que se note la diferencia entre porcentajes chicos: t = 1 + ln(% del país ÷ % mayor) ÷ ln(100), limitado entre 0 y 1; el color es la mezcla en oklab entre #c4b7f2 (t = 0) y #7a5cdb (t = 1). Con 1/100 del mayor o menos, #c4b7f2.
  - El % mayor es el más alto entre los países reconocidos que se muestran: con filtros, la escala se recalcula. Con un solo país, lleva #7a5cdb.
  - Los colores son los mismos en los temas Oscuro y OLED.

### 6.3 Dividendos

- Selector: Todos los años o un año.
- **Acumulado por papel:** barras verticales de mayor a menor, un ticker por barra (texto inclinado). Tocando una barra se ven debajo solo la empresa y su total (del año elegido, o de todos los años). Sin selección, debajo no se ve nada: el total está solo arriba a la derecha.
- **Total por año** (solo con «Todos los años», arriba de la lista de totales por año): una columna por año con lo cobrado de todos los papeles (también los vendidos) y la línea «Invertido».
  - Años seguidos, desde el primero con dividendos hasta el actual; un año sin cobros queda sin columna.
  - **Invertido** es el costo de lo que se tenía al 31/12 de cada año (5.1); en el año en curso, el de lo que se tiene hoy. Empieza en el primer año con tenencia (o en la primera columna, si es anterior); si se vendió todo, baja a cero. Siempre visible.
  - Dos escalas, las dos desde cero: dividendos a la izquierda e Invertido a la derecha. La línea es la gris punteada de los otros gráficos, con un borde del color de la tarjeta y un punto por año para distinguirla sobre las columnas.
  - Debajo, un dato por renglón: sin selección, «Todos los años», Dividendos, Invertido hoy y Rendimiento 12 meses; con un año, el año, Dividendos, Invertido al 31/12 y Rendimiento (en el actual, Invertido hoy). «—» si no hubo cobros o todavía no había compras.
  - **Rendimiento 12 meses:** el «Rendimiento por dividendos» de 5.1 de toda la cartera = dividendos de los últimos 12 meses de los papeles que hoy se tienen (los vendidos no cuentan) ÷ Invertido hoy.
  - **Rendimiento de un año** = dividendos de ese año (todos los papeles) ÷ Invertido al 31/12 de ese año; en el año en curso, ÷ Invertido hoy.
  - Los dos se calculan siempre en dólares (no cambian al pasar a $), con un decimal; «—» si no hubo cobros o lo invertido es cero.
- **Calendario** del año elegido (tocar un mes muestra lo cobrado) o, con «Todos los años», total por año con su rendimiento (el mismo de «Total por año»), como monto · rendimiento.
- **Tabla por papel:** total, últimos 12 meses y rendimiento. Se ordena tocando los encabezados:
  - Papel, de la A a la Z; Total, 12 meses y Rendimiento, de mayor a menor. Tocar el mismo encabezado invierte el orden.
  - Por el valor exacto, en la moneda elegida. Empates, por ticker de la A a la Z; los papeles con «—» van siempre al final, en los dos sentidos.
  - La primera vez, alfabético. El orden elegido se guarda en el navegador y no cambia con el año, la moneda ni los precios nuevos.
  - El encabezado activo se destaca, con una flecha (↑ ascendente, ↓ descendente) cuyo lugar está siempre reservado: las columnas no se mueven. Son botones de 44 px de alto, con teclado, e informan el orden a los lectores de pantalla (`aria-sort`).
- **Por papel y año** (justo antes de «Por año (u$s)»): el mismo gráfico, con los mismos años y sin rendimiento, de un solo papel y su propia línea «Invertido». Siempre todos los años, aunque arriba haya uno elegido.
  - Papel: una ventana con los que cobraron algún dividendo (también los vendidos), de mayor a menor total en la moneda elegida, con ticker, empresa y total. Tocar uno lo elige y cierra; «Atrás» cierra solo la ventana.
  - Al abrir la app, el que más cobró en total, en dólares. La elección no se guarda.
- **Elegir una columna** (Acumulado por papel, Total por año, Por papel y año):
  - Tocarla la elige: las demás se atenúan. Tocar otra cambia la selección. Tocar la misma, o cualquier lugar fuera del gráfico, vuelve al total.
  - Cambiar entre u$s y $ no quita la selección: sus datos pasan a la otra moneda.
  - Arrastrar de costado, con el dedo o el mouse, va cambiando la columna; al soltar, la última queda elegida (soltar no cuenta como otro toque). Desplazar la pantalla no elige ni quita nada, y pasar el mouse por encima tampoco.
  - El alto de la tarjeta no cambia: se reserva el lugar de la lectura más larga.
- **Por año (u$s):** papeles en filas (también los vendidos que cobraron dividendos, con el ticker en gris) y años en columnas, del más reciente al más viejo, más la columna Total; ordenada por total cobrado, de mayor a menor; al final, la fila de totales por año. La primera columna (papel) queda fija al desplazarse de costado. Siempre todos los años, en dólares (sin pasar a pesos). Los totales coinciden con el detalle de cada papel, con los movimientos y con los dos gráficos por año (`tests/dividendos.test.ts`; la pantalla, en `tests/navegador/dividendos.spec.ts`).

## 7. Diseño

- Mismo lenguaje visual que las otras apps: tema oscuro, acento violeta, verde para ganancia y rojo para pérdida.
- Botones y zonas táctiles de al menos 44 px; mismas etiquetas en toda la app.
- **Tablas:** la columna del papel (o la primera, si no hay papel) a la izquierda; las demás, centradas.
- El año actual se muestra como los demás, sin «(en curso)», en toda la app.
- Gráficos dibujados en SVG dentro de la app. Mapa con una librería libre instalada con npm (el prototipo usa el mapa mundial de jsvectormap, licencia MIT).
- Cuando no hay datos: «Sin datos».
- **Ícono:** cuadrado #16161a con esquinas redondeadas, una línea de evolución clara (#ececf1) y un punto violeta (#7f5af0) al final. Diseño en `scripts/icono-dibujo.mjs`; `scripts/iconos.mjs` genera `public/icono.svg` y los PNG (con `--vistas`, también vistas recortadas en círculo en `docs/iconos/`):
  - el dibujo (línea y punto) se centra por el menor círculo que lo contiene y se achica para que entre completo, con margen, en un recorte redondo;
  - común (192 y 512 px, favicon de 32 px): el dibujo llega a ~44 de 120 desde el centro, dentro del círculo inscripto (60);
  - apple-touch-icon de 180 px: igual, a sangre;
  - maskable para Android (192 y 512 px): fondo #16161a a sangre, sin esquinas; el dibujo llega a ~30 de 120, dentro del círculo central que muestra Android (72 de 108 dp: radio 40 de 120).
- **Nombre de la app** (instalada y título de la página): «Inversiones».
- `theme_color` y `background_color` del manifest: #16161a.
- **Tema** (Ajustes › Apariencia): Oscuro u OLED.
  - OLED: fondo #000000; tarjetas y paneles apenas más claros (#0e0e11) con los bordes de siempre. Textos, acento, verde, rojo y gráficos no cambian.
  - La elección se guarda en el teléfono (almacenamiento local del navegador) y se aplica antes del primer dibujo al reabrir.
  - La barra de estado de Android toma el color del tema (#16161a u #000000).

## 8. Pendiente

- Uso en la PC del trabajo: sin definir. Por ahora, celular.
