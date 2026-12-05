import { useEffect, useState } from 'react'

/**
 * CUÁNTO SE ESPERA ENTRE TECLA Y TECLA ANTES DE PREGUNTARLE AL SERVIDOR.
 *
 * El buscador de Mis ventas ahora consulta la base, así que cada letra sería
 * una consulta: escribir "Jamón" son cinco, y las cuatro primeras se tiran.
 * Peor en el mostrador, donde el que escribe con un dedo deja medio segundo
 * entre letra y letra y vería la tabla parpadear en cada una.
 *
 * 350 ms es lo que tarda en notarse una pausa al escribir. Más corto no ahorra
 * consultas; más largo se siente como que el buscador no responde, que es
 * exactamente la sensación que no queremos en una pantalla que ya contestaba
 * mal.
 */
export const ESPERA_DEL_BUSCADOR = 350

/**
 * Devuelve `valor`, pero recién cuando deja de cambiar por `espera`
 * milisegundos.
 *
 * Lo que se escribe se ve al instante (eso es el `useState` de la pantalla);
 * lo que viaja al servidor es esto.
 */
export function useEsperaEntreTeclas<T>(valor: T, espera = ESPERA_DEL_BUSCADOR): T {
  const [reposado, setReposado] = useState(valor)

  useEffect(() => {
    const t = setTimeout(() => setReposado(valor), espera)
    // Cada tecla cancela el reloj de la anterior: por eso se consulta una vez
    // al final y no una por letra.
    return () => clearTimeout(t)
  }, [valor, espera])

  return reposado
}
