import { useSyncExternalStore } from 'react'
import type { TamanoDeLetra } from './letra'

/**
 * EL TAMAÑO DE LETRA QUE ESTÁ PUESTO AHORA, Y QUE VUELVE A PINTAR CUANDO CAMBIA.
 *
 * `tamanoDeLetraGuardado()` mira el almacenamiento una sola vez, así que la
 * pantalla que decide algo con eso (Stock, que con letra grande junta las
 * acciones en un menú) se queda con el valor que había al pintarse. Y cambiar
 * la letra desde el menú de arriba NO la vuelve a pintar: la página cuelga del
 * <Outlet> del AppLayout y React se saltea ese subárbol cuando el elemento es
 * el mismo, así que el cambio recién se veía al entrar de nuevo a la pantalla.
 *
 * Acá se mira la clase del <html>, que es donde `aplicarTamanoDeLetra` deja la
 * decisión, y un observador avisa apenas cambia.
 */
export function tamanoDeLetraPuesto(): TamanoDeLetra {
  const clases = document.documentElement.classList
  if (clases.contains('letra-muy-grande')) return 'muy-grande'
  if (clases.contains('letra-grande')) return 'grande'
  return 'normal'
}

function mirarLaClaseDelHtml(avisar: () => void): () => void {
  const observador = new MutationObserver(avisar)
  observador.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => observador.disconnect()
}

/** El tamaño de letra de este equipo, en vivo. */
export function useTamanoDeLetra(): TamanoDeLetra {
  return useSyncExternalStore(mirarLaClaseDelHtml, tamanoDeLetraPuesto, () => 'normal')
}
