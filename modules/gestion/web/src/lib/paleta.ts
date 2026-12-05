/**
 * LOS COLORES DE MARCA QUE OFRECEMOS.
 *
 * El acento lo elige el cliente, pero elegir de una lista buena es mejor que
 * elegir de un círculo de infinitos colores: el que abre el selector libre
 * termina en un celeste que no se lee, o en el mismo azul de todos.
 *
 * TODOS ESTOS ESTÁN MEDIDOS: llevan texto blanco encima con 4,5 de contraste o
 * más, que es el mínimo para que el botón de cobrar se lea en la tablet de un
 * local con sol. Los que no llegaban quedaron afuera aunque se vieran lindos:
 * el naranja fuerte (3,6), el esmeralda (3,8) y el turquesa (3,7) son las
 * ausencias que más se notan, y es a propósito.
 *
 * El selector libre sigue estando: si la marca del cliente es un color puntual,
 * manda su marca. La lista es para el otro noventa por ciento, que no tiene un
 * color definido y solo quiere que se vea bien.
 */
export interface ColorDeMarca {
  nombre: string
  hex: string
  /** Para quién suele quedar bien. Es una sugerencia, no una regla. */
  sugerido: string
}

export const PALETA_DE_MARCA: ColorDeMarca[] = [
  { nombre: 'Azul', hex: '#1d4ed8', sugerido: 'Para cualquier negocio' },
  { nombre: 'Marino', hex: '#1e3a8a', sugerido: 'Distribuidora, bodega' },
  { nombre: 'Índigo', hex: '#4f46e5', sugerido: 'Para cualquier negocio' },
  { nombre: 'Violeta', hex: '#7c3aed', sugerido: 'Minimarket, botillería' },
  { nombre: 'Vino', hex: '#9f1239', sugerido: 'Botillería' },
  { nombre: 'Rojo', hex: '#dc2626', sugerido: 'Botillería, minimarket' },
  { nombre: 'Ladrillo', hex: '#c2410c', sugerido: 'Panadería' },
  { nombre: 'Ámbar', hex: '#b45309', sugerido: 'Panadería, verdulería' },
  { nombre: 'Verde', hex: '#15803d', sugerido: 'Verdulería, almacén' },
  { nombre: 'Oliva', hex: '#4d7c0f', sugerido: 'Verdulería' },
  { nombre: 'Cian', hex: '#0e7490', sugerido: 'Distribuidora' },
  { nombre: 'Grafito', hex: '#374151', sugerido: 'Sin color, todo sobrio' },
]
