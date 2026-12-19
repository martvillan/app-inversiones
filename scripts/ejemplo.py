# Genera planillas de EJEMPLO con datos inventados (no son datos reales).
# Uso: python3 scripts/ejemplo.py   (requiere openpyxl)
from datetime import date
from openpyxl import Workbook

MOV = ['Fecha', 'Operación', 'Ticker', 'Cantidad', 'Monto ARS', 'Comisión ARS', 'CCL', 'Moneda', 'Monto USD']
CAT = ['Ticker', 'Empresa', 'Sector', 'País', 'Ratio']

catalogo = [
    ['AAPL', 'Apple Inc.', 'Tecnología', 'EE.UU.', 20],
    ['KO', 'The Coca-Cola Company', 'Consumo', 'EE.UU.', 5],
    ['MSFT', 'Microsoft Corp.', 'Tecnología', 'EE.UU.', 30],
    ['VIST', 'Vista Energy', 'Energía', 'México', 3],
    ['BRK.B', 'Berkshire Hathaway B', 'Finanzas', 'EE.UU.', 22],
]
movimientos = [
    [date(2026, 1, 5), 'Compra', 'AAPL', 40, 1234567.89, 6172.84, 1210.5, 'ARS', None],
    [date(2026, 2, 28), 'Compra', 'KO', 25, 410000, 2050, 1225, 'ARS', None],
    [date(2026, 3, 31), 'Venta', 'AAPL', 10, 330000.5, 1650, 1240.25, 'ARS', None],
    [date(2026, 5, 15), 'Dividendo', 'KO', None, None, None, None, 'USD', 1.23],
    # CEDEARs recibidos por cambio de ratio: monto y comisión en 0 (válido)
    [date(2026, 6, 1), 'Compra', 'MSFT', 15, 0, 0, 1250, 'ARS', None],
    [date(2026, 12, 31), 'Dividendo', 'AAPL', None, 850.75, None, None, 'ARS', None],
]

def libro(mov, cat, nombre):
    wb = Workbook()
    ws = wb.active
    ws.title = 'Movimientos'
    ws.append(MOV)
    for f in mov:
        ws.append(f)
    for c in ws['A'][1:]:
        if isinstance(c.value, date):
            c.number_format = 'DD/MM/YYYY'
    wc = wb.create_sheet('Catálogo')
    wc.append(CAT)
    for f in cat:
        wc.append(f)
    wb.save(nombre)

libro(movimientos, catalogo, 'ejemplo/cartera-ejemplo.xlsx')

# Variante con errores a propósito, para ver la lista de errores.
mov_err = movimientos + [
    ['31/02/2026', 'Compra', 'AAPL', 5, 100, 1, 1200, 'ARS', None],   # fecha inexistente
    [date(2026, 7, 1), 'Compra', 'TSLA', 5, 100, 1, 1200, 'ARS', None],  # no está en catálogo
    [date(2026, 7, 2), 'Venta', 'KO', 0, 100, 1, 0, 'ARS', None],     # cantidad y CCL en 0
    [date(2026, 7, 3), 'Dividendo', 'KO', None, None, None, None, 'USD', None],  # falta monto USD
    [date(2026, 7, 4), 'Compra', 'KO', 1, -5, None, 1200, 'ARS', None],  # monto negativo, comisión vacía
    [date(2026, 7, 5), 'Transferencia', 'KO', 1, 1, 1, 1, 'ARS', None],  # operación inválida
    ['05/08/2026', 'compra', 'ko', '2', '1.234,56', '0', '1.250,5', 'ARS', None],  # texto en formato argentino: válido
]
cat_err = catalogo + [
    ['KO', 'Repetido', 'Consumo', 'EE.UU.', 5],
    ['XYZ', 'Ratio cero', 'Otro', 'EE.UU.', 0],
]
libro(mov_err, cat_err, 'ejemplo/cartera-ejemplo-con-errores.xlsx')
print('ok')
