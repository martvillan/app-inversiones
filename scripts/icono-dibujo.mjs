// Diseño del ícono: fondo, dibujo (línea y punto) y escalas. Lo usan
// scripts/iconos.mjs (genera los archivos) y la prueba de geometría.

export const FONDO = '#16161a'

/** Línea de evolución: vértices y grosor (puntas redondeadas). */
export const LINEA = { puntos: [[28, 88], [55, 60], [72, 74], [94, 40]], grosor: 10, color: '#ececf1' }
/** Punto violeta al final de la línea. */
export const PUNTO = { cx: 96, cy: 36, r: 8, color: '#7f5af0' }

/**
 * Centro del menor círculo que contiene todo el dibujo (con el grosor de la
 * línea): (63,2; 61,1), radio 49,3. El dibujo se centra en (60, 60) por
 * este punto, así queda parejo dentro de un recorte redondo.
 */
export const CENTRO = [63.2, 61.1]
export const RADIO_DIBUJO = 49.3

/**
 * Escalas, sobre un lado de 120:
 * - común: el dibujo llega a ~44 del centro, dentro del círculo inscripto
 *   (60) con margen, y también dentro de la zona segura de maskable (48);
 * - maskable: Android muestra solo el círculo central de 72 de 108 dp
 *   (radio 40 de 120); el dibujo llega a ~30, con margen.
 */
export const ESCALA_COMUN = 0.89
export const ESCALA_MASKABLE = 0.6

export const dibujo = (escala, centro = CENTRO) => `<g transform="translate(60 60) scale(${escala}) translate(${-centro[0]} ${-centro[1]})">
    <polyline points="${LINEA.puntos.map((p) => p.join(',')).join(' ')}" fill="none"
      stroke="${LINEA.color}" stroke-width="${LINEA.grosor}"
      stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${PUNTO.cx}" cy="${PUNTO.cy}" r="${PUNTO.r}" fill="${PUNTO.color}"/>
  </g>`

/** Ícono común: cuadrado con esquinas redondeadas. */
export const svgComun = (escala = ESCALA_COMUN, centro = CENTRO) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
  <rect width="120" height="120" rx="26" fill="${FONDO}"/>
  ${dibujo(escala, centro)}
</svg>
`
/** A sangre, sin esquinas: maskable y apple-touch-icon (iOS redondea por su cuenta). */
export const svgSangre = (escala, centro = CENTRO) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
  <rect width="120" height="120" fill="${FONDO}"/>
  ${dibujo(escala, centro)}
</svg>
`

/** Distancia máxima del dibujo al centro (60, 60) del ícono, con esa escala. */
export function alcance(escala, centro = CENTRO) {
  const a = (x, y) => [60 + escala * (x - centro[0]), 60 + escala * (y - centro[1])]
  const partes = [
    ...LINEA.puntos.map(([x, y]) => [...a(x, y), (escala * LINEA.grosor) / 2]),
    [...a(PUNTO.cx, PUNTO.cy), escala * PUNTO.r],
  ]
  return Math.max(...partes.map(([x, y, r]) => Math.hypot(x - 60, y - 60) + r))
}
