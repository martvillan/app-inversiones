// Ayudantes de las pruebas con carpeta de datos: la carpeta elegida se simula
// con una carpeta real del almacenamiento privado del navegador (OPFS), con
// otros archivos que la app no debe tocar. Todo con datos inventados.
import { expect, type Page } from '@playwright/test'
import { abrirAjustes } from './ayudantes'
import { planillaPrototipo } from './simulacion'

export const ARCHIVOS = ['ajustes.csv', 'catalogo.csv', 'movimientos.csv', 'relleno.csv']
export const AJENOS: Record<string, string> = { 'cartera.xlsx': 'planilla inventada', 'notas.txt': 'otra cosa' }

/** showDirectoryPicker devuelve la carpeta «datos» de OPFS (con archivos ajenos). */
export async function simularCarpeta(page: Page) {
  await page.addInitScript((ajenos) => {
    ;(window as unknown as Record<string, unknown>).showDirectoryPicker = async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('datos', { create: true })
      for (const [n, t] of Object.entries(ajenos)) {
        try {
          await dir.getFileHandle(n)
        } catch {
          const w = await (await dir.getFileHandle(n, { create: true })).createWritable()
          await w.write(t)
          await w.close()
        }
      }
      return dir
    }
  }, AJENOS)
}

/** Texto (y fecha) de cada archivo de la carpeta, con los de respaldo/. */
export const leerCarpeta = (page: Page) =>
  page.evaluate(async () => {
    const r: Record<string, { texto: string; mod: number }> = {}
    const recorrer = async (d: FileSystemDirectoryHandle, pre: string) => {
      for await (const [n, h] of d.entries()) {
        if (h.kind === 'directory') await recorrer(h as FileSystemDirectoryHandle, `${pre}${n}/`)
        else {
          const f = await (h as FileSystemFileHandle).getFile()
          // Con el BOM, tal como está en el archivo (f.text() lo saca).
          r[pre + n] = { texto: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await f.arrayBuffer()), mod: f.lastModified }
        }
      }
    }
    await recorrer(await (await navigator.storage.getDirectory()).getDirectoryHandle('datos'), '')
    return r
  })

/** Escribe un archivo en la carpeta «por fuera» de la app (como Syncthing u otra app). */
export const escribirAfuera = (page: Page, nombre: string, texto: string) =>
  page.evaluate(
    async ([n, t]) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('datos')
      const w = await (await dir.getFileHandle(n, { create: true })).createWritable()
      await w.write(t)
      await w.close()
    },
    [nombre, texto],
  )

export const valor = async (page: Page) => {
  await expect(page.locator('#t-valor')).toHaveText(/^u\$s [\d.]+,\d\d$/)
  return page.locator('#t-valor').innerText()
}
export const resultado = (page: Page) => page.locator('#t-resultado').innerText()
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Elige la carpeta (vacía) e importa la planilla del prototipo (o la que se pase); queda abierto Importar desde Excel. */
export async function importarPrototipo(page: Page, xlsx: Uint8Array = planillaPrototipo()) {
  await page.goto('/')
  await page.click('#btn-carpeta-inicio')
  await abrirAjustes(page, 'importar')
  const [selector] = await Promise.all([page.waitForEvent('filechooser'), page.click('#btn-importar-elegir')])
  await selector.setFiles({ name: 'cartera.xlsx', mimeType: XLSX, buffer: Buffer.from(xlsx) })
  await expect(page.locator('#importar-mensaje')).toHaveText(/^Leído: /)
  await page.click('#btn-importar')
  await expect(page.locator('#importar-mensaje')).toContainText('Importado y verificado: ')
}
