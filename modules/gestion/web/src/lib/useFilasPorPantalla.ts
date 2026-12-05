import { useState } from 'react'
import { filasQueCaben } from './celdas'

/**
 * Cuántas filas muestra una tabla en este equipo (ver `filasQueCaben`).
 * `ocupado` es el alto, en rem, de lo que la pantalla muestra además de las
 * filas: su título, los filtros, la cabecera y el pie. Se mide al entrar:
 * si cambiara al mover la ventana, la página que se mira saltaría sola.
 */
export function useFilasPorPantalla(ocupado: number): number {
  const [filas] = useState(() => {
    // En rem, porque con letra grande crecen las filas y todo lo demás.
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
    const conDedo = window.matchMedia('(pointer: coarse)').matches
    // El área de contenido, ya sin la barra de arriba ni los avisos.
    const alto = document.querySelector('main')?.clientHeight ?? window.innerHeight
    return filasQueCaben({ alto: alto / rem, ocupado, fila: conDedo ? 2.75 : 2.25 })
  })
  return filas
}
