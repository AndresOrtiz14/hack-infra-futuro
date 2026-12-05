import { useState } from 'react'
import { DE_A_CUANTOS, cuantosMostrar, deAPoco, verMas, type Avance, type Tramo } from './de-a-poco'

/**
 * La lista de a 50 en una pantalla (ver `lib/de-a-poco`).
 *
 * `clave` es todo lo que filtra la lista junto (pestaña, búsqueda, categoría):
 * cuando cambia, se vuelve a las primeras 50 sin un efecto que dibuje primero
 * la lista larga y después la corte. Cuando la lista solo se recarga (se anotó
 * una llegada), la clave es la misma y la pantalla se queda donde iba.
 */
export function useDeAPoco<T>(lista: readonly T[], clave: string): Tramo<T> & { verMas: () => void } {
  const [avance, setAvance] = useState<Avance>({ clave, mostrando: DE_A_CUANTOS })
  const tramo = deAPoco(lista, cuantosMostrar(avance, clave))
  return { ...tramo, verMas: () => setAvance((a) => verMas(a, clave)) }
}
