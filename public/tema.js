// Aplica el tema guardado (Configuración) antes del primer dibujo, para que
// no se vea un destello del tema oscuro al abrir en OLED. Lo mismo hace
// src/ui/tema.ts al cambiarlo.
;(function () {
  try {
    var t = JSON.parse(localStorage.getItem('cedears-prefs') || '{}').tema
    if (t === 'oled') {
      document.documentElement.setAttribute('data-tema', 'oled')
      var m = document.querySelector('meta[name="theme-color"]')
      if (m) m.setAttribute('content', '#000000')
    }
  } catch (e) {
    // sin localStorage: tema oscuro
  }
})()
