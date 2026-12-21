// Código común de las Pages Functions (fuera de functions/ para que no sea una ruta).

export function json(cuerpo: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  })
}

/**
 * Solo pedidos del propio sitio, POST y JSON. Devuelve una respuesta de
 * error, o null si el pedido es válido.
 */
export function validarPedido(request: Request): Response | null {
  const origen = new URL(request.url).origin
  const origenPedido = request.headers.get('Origin')
  const sitio = request.headers.get('Sec-Fetch-Site')
  if (origenPedido !== origen || (sitio !== null && sitio !== 'same-origin')) {
    return json({ error: 'Pedido rechazado: solo se aceptan pedidos desde el propio sitio.' }, 403)
  }
  if (request.method !== 'POST') return json({ error: 'Usar POST.' }, 405, { Allow: 'POST' })
  if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
    return json({ error: 'Content-Type debe ser application/json.' }, 415)
  }
  return null
}

export const FORMATO_TICKER = /^[A-Z0-9][A-Z0-9.\-]{0,14}$/

/** Caché en memoria de la instancia más Cache API (si está disponible). */
export function crearCache<T>(espacio: string, ttlMs: number) {
  const memoria = new Map<string, { dato: T; vence: number }>()
  const clave = (origen: string, k: string) => new Request(`${origen}/__cache/${espacio}/${encodeURIComponent(k)}`)
  return {
    async leer(origen: string, k: string): Promise<T | null> {
      const ahora = Date.now()
      const m = memoria.get(k)
      if (m && m.vence > ahora) return m.dato
      try {
        const r = await caches.default.match(clave(origen, k))
        if (r) {
          const { dato, vence } = (await r.json()) as { dato: T; vence: number }
          if (vence > ahora) {
            memoria.set(k, { dato, vence })
            return dato
          }
        }
      } catch {
        // La Cache API puede no estar disponible (p. ej. en *.pages.dev).
      }
      return null
    },
    async guardar(origen: string, k: string, dato: T): Promise<void> {
      const vence = Date.now() + ttlMs
      memoria.set(k, { dato, vence })
      try {
        await caches.default.put(
          clave(origen, k),
          new Response(JSON.stringify({ dato, vence }), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${Math.round(ttlMs / 1000)}` },
          }),
        )
      } catch {
        // ver leer
      }
    },
  }
}

/** Ventana deslizante de consultas (por instancia del worker). */
export function crearLimitador(maximo: number, ventanaMs: number) {
  const marcas: number[] = []
  return {
    libres(ahora = Date.now()): number {
      while (marcas.length && marcas[0] <= ahora - ventanaMs) marcas.shift()
      return maximo - marcas.length
    },
    anotar(ahora = Date.now()) {
      marcas.push(ahora)
    },
  }
}
