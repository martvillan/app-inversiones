# Genera planillas de EJEMPLO con datos inventados (no son datos reales),
# en el formato de la planilla real del usuario:
# - las hojas tienen nombres cualquiera: la app las reconoce por la fila 1;
# - columnas en otro orden y columnas extra (se ignoran);
# - Comision es una fórmula, guardada con su valor calculado (como Excel o
#   Google Sheets; openpyxl no lo guarda, así que se agrega en el XML);
# - filas arrastradas con "Compra" y fórmulas, sin Ticker ni Cantidad;
# - fechas reales y como texto; filas fuera de orden;
# - en los movimientos, los títulos están en la fila 3 (arriba hay texto);
# - Ratio como texto "20:1", como duración [h]:mm:ss y como número.
# Uso: python3 scripts/ejemplo.py   (requiere openpyxl)
import re
import zipfile
from datetime import date, timedelta
from openpyxl import Workbook

MOV = ['Fecha', 'CCL', 'Ticker', 'Precio', 'Cantidad', 'Comision', 'Operación', 'Dividendo USD', 'Notas']
CAT = ['Ticker', 'Ratio', 'Name', 'Location', 'Industry', 'Precio hoy']
TASA = 0.005  # comisión inventada: 0,5 % del monto

catalogo = [
    ['AAPL', '20:1', 'Apple Inc.', 'Estados Unidos', 'Tecnología', None],
    # Google Sheets guardó "5:1" como duración 5:01:00
    ['KO', timedelta(hours=5, minutes=1), 'The Coca-Cola Company', 'Estados Unidos', 'Consumo', None],
    ['MSFT', 30, 'Microsoft Corp.', 'Estados Unidos', 'Tecnología', None],
    ['VIST', '3:1', 'Vista Energy', 'México', 'Energía', None],
    ['BRK.B', '22:1', 'Berkshire Hathaway B', 'Estados Unidos', 'Finanzas', None],
]
# [Fecha, CCL, Ticker, Precio, Cantidad, Operación, Dividendo USD, Notas]
movimientos = [
    [date(2026, 1, 5), 1210.5, 'AAPL', 30864.2, 40, 'Compra', None, None],
    ['28/02/2026', 1225, 'KO', 16400, 25, 'Compra', None, 'fecha como texto'],
    [date(2026, 3, 31), 1240.25, 'AAPL', 33000.05, 10, 'Venta', None, None],
    [date(2026, 5, 15), None, 'KO', None, None, 'Dividendo', 1.23, None],
    # CEDEARs recibidos por cambio de ratio: Compra con Precio 0, sin CCL
    [date(2026, 6, 1), None, 'MSFT', 0, 15, 'Compra', None, 'cambio de ratio'],
    ['10/07/2026', '1.250,5', 'VIST', '$ 12.345,67', 30, 'Compra', None, 'números como texto'],
    [date(2026, 12, 10), None, 'AAPL', None, None, 'Dividendo', 2.5, None],
    # Dividendo viejo cargado al final: el orden de las filas no importa
    ['01/04/2026', None, 'KO', None, None, 'Dividendo', 0.9, 'cargado después'],
]
ARRASTRADAS = 12


def comision(precio, cantidad):
    try:
        return round(float(precio) * float(cantidad) * TASA, 2)
    except (TypeError, ValueError):
        return 0


def libro(mov, cat, nombre, sin_columna=None):
    wb = Workbook()
    wc = wb.active
    wc.title = 'Tickers'
    titulos_cat = [t for t in CAT if t != sin_columna]
    wc.append(titulos_cat)
    for f in cat:
        fila = [v for t, v in zip(CAT, f) if t != sin_columna]
        wc.append(fila)
        for c in wc[wc.max_row]:
            if isinstance(c.value, timedelta):
                c.number_format = '[h]:mm:ss'
    ws = wb.create_sheet('Hoja 1')
    # Arriba de los títulos hay texto: la app lo ignora (títulos en la fila 3).
    ws.append(['Mis inversiones (datos inventados)'])
    ws.append(['Nota: comisión 0,5 %', None, None, None, None, None, None, None, 'actualizado a mano'])
    ws.append(MOV)
    valores = {}  # celda de fórmula -> valor calculado
    filas = [list(f) for f in mov] + [[None, None, None, None, None, 'Compra', None, None]] * ARRASTRADAS
    for i, (fecha, ccl, ticker, precio, cant, op, div, nota) in enumerate(filas, start=4):
        # Comision: fórmula en todas las filas, como en la planilla real.
        ws.append([fecha, ccl, ticker, precio, cant, f'=IF(D{i}="",0,ROUND(D{i}*E{i}*{TASA},2))', op, div, nota])
        valores[f'F{i}'] = comision(precio, cant) if isinstance(precio, (int, float)) else 0
        if isinstance(precio, str):
            valores[f'F{i}'] = comision(precio.replace('$', '').replace('.', '').replace(',', '.'), cant)
        if isinstance(fecha, date):
            ws.cell(i, 1).number_format = 'DD/MM/YYYY'
    wb.save(nombre)
    agregar_valores(nombre, 'xl/worksheets/sheet2.xml', valores)


def agregar_valores(nombre, hoja, valores):
    """Guarda el valor calculado de cada fórmula (<f>…</f><v>…</v>)."""
    with zipfile.ZipFile(nombre) as z:
        archivos = {n: z.read(n) for n in z.namelist()}
    xml = archivos[hoja].decode()

    def poner(m):
        ref = m.group(1)
        return f'{m.group(0)[: -len("</c>")]}<v>{valores[ref]}</v></c>' if ref in valores else m.group(0)

    xml = re.sub(r'<c r="([A-Z]+\d+)"[^>]*>(?:<f>[^<]*</f>)(?:<v\s*/>|<v></v>)?</c>', poner, xml)
    xml = re.sub(r'<v\s*/>|<v></v>', '', xml)
    archivos[hoja] = xml.encode()
    with zipfile.ZipFile(nombre, 'w', zipfile.ZIP_DEFLATED) as z:
        for n, b in archivos.items():
            z.writestr(n, b)


libro(movimientos, catalogo, 'ejemplo/cartera-ejemplo.xlsx')

# Variante con errores a propósito, para ver la lista de errores.
mov_err = movimientos + [
    ['31/02/2026', 1200, 'AAPL', 20, 5, 'Compra', None, 'fecha inexistente'],
    [date(2026, 7, 1), 1200, 'TSLA', 20, 5, 'Compra', None, 'no está en el catálogo'],
    [date(2026, 7, 2), 0, 'KO', 0, 3, 'Venta', None, 'venta con Precio y CCL en 0'],
    [date(2026, 7, 3), None, 'KO', None, None, 'Dividendo', 'abc', 'dividendo no numérico'],
    [date(2026, 7, 4), 1200, 'KO', -5, 1, 'Compra', None, 'precio negativo'],
    [date(2026, 7, 5), 1200, 'KO', 1, 1, 'Transferencia', None, 'operación inválida'],
    [date(2026, 7, 6), 1200, 'KO', 1, 1, None, None, 'sin operación'],
    ['05/08/2026', '1.250,5', 'ko', '$ 1.234,56', '2', 'compra', None, 'texto en formato argentino: válido'],
]
cat_err = catalogo + [
    ['KO', '5:1', 'Repetido', 'Estados Unidos', 'Consumo', None],
    ['XYZ', 0, 'Ratio cero', 'Estados Unidos', 'Otro', None],
    ['ABC', 'abc:1', 'Ratio inválido', 'Estados Unidos', 'Otro', None],
]
libro(mov_err, cat_err, 'ejemplo/cartera-ejemplo-con-errores.xlsx')
print('ok')
