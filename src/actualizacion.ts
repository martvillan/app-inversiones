// Registro del service worker y aviso de versión nueva.
// Cuando hay una versión nueva instalada y esperando, se muestra el aviso;
// al tocar "Actualizar" se activa y la página se recarga.

export function registrarServiceWorker(aviso: HTMLElement, boton: HTMLButtonElement): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return

  // Solo hay "versión nueva" si esta página ya estaba controlada por una
  // versión anterior (en la primera instalación no se avisa).
  const habiaVersion = !!navigator.serviceWorker.controller
  let pidioActualizar = false
  let recargando = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Recargar solo cuando el usuario tocó "Actualizar".
    if (!pidioActualizar || recargando) return
    recargando = true
    location.reload()
  })

  window.addEventListener('load', async () => {
    let reg: ServiceWorkerRegistration
    try {
      reg = await navigator.serviceWorker.register('./sw.js')
    } catch (e) {
      console.error('No se pudo registrar el service worker', e)
      return
    }
    const mostrar = (sw: ServiceWorker) => {
      aviso.hidden = false
      boton.onclick = () => {
        pidioActualizar = true
        boton.disabled = true
        sw.postMessage('ACTIVAR_VERSION_NUEVA')
      }
    }
    // Ya había una versión esperando (p. ej. se descargó en la visita anterior).
    if (reg.waiting && habiaVersion) mostrar(reg.waiting)
    reg.addEventListener('updatefound', () => {
      const nuevo = reg.installing
      if (!nuevo) return
      nuevo.addEventListener('statechange', () => {
        // Solo avisar si ya había una versión controlando (no en la primera instalación).
        if (nuevo.state === 'installed' && habiaVersion) mostrar(nuevo)
      })
    })
    // Buscar versiones nuevas al volver a la app.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {})
    })
  })
}

/** Pide al service worker activo su versión (hash del build). */
export async function versionServiceWorker(): Promise<string | null> {
  const sw = navigator.serviceWorker?.controller
  if (!sw) return null
  return new Promise((resolve) => {
    const canal = new MessageChannel()
    const t = setTimeout(() => resolve(null), 1500)
    canal.port1.onmessage = (e) => {
      clearTimeout(t)
      resolve(typeof e.data === 'string' ? e.data : null)
    }
    sw.postMessage('VERSION', [canal.port2])
  })
}
