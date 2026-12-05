/**
 * LO QUE SE VA CON LA SESIÓN AL APRETAR "CERRAR SESIÓN".
 *
 * El navegador del mostrador lo usa más de una persona. Cerrar sesión es decir
 * "ya no estoy acá", así que lo que era de quien se fue no puede quedar a la
 * vista del que entra después. La sesión misma (`tokens.clear`) y el carrito a
 * medio armar (`olvidarCarrito`) se borran en su lugar; esto es lo demás.
 *
 * Lo que NO está acá, a propósito:
 * - los cobros pendientes y el intento de cobro en curso: son plata que todavía
 *   no se acreditó, y borrarlos la perdería;
 * - las preferencias de la pantalla (tamaño de letra, menú plegado) y la última
 *   empresa usada: son del equipo, no de la persona, y no dicen nada de nadie.
 *
 * Lo que sí: los datos para entrar (empresa, correo y usuario del dueño) que
 * se muestran una vez, al crear el negocio. Nunca la contraseña. Y quién era
 * para la medición de uso, que sigue con una persona nueva.
 */
import { olvidarPersona } from './analitica'
import { olvidarTodo } from './memoria-de-pantalla'
import { SESION_DE_LA_CAJA } from './sesion-sin-internet'

// Escrita acá y no importada de `recorrido.ts` para no colgar el inicio de
// sesión de todo el menú; el test comprueba que es la misma.
export const DATOS_PARA_ENTRAR = 'gestio.datos.para.entrar'

/**
 * La cuenta a medio armar de la caja instalada y las que quedaron en espera
 * (ver `caja-instalada/lib/carrito`): como el carrito del mostrador, se van
 * con quien se fue. Escritas acá por lo mismo que la de arriba; el test
 * comprueba que son las mismas.
 */
export const CUENTA_DE_LA_CAJA_INSTALADA = 'gestio.caja-instalada.cuenta'
export const EN_ESPERA_DE_LA_CAJA_INSTALADA = 'gestio.caja-instalada.en-espera'

/**
 * Y quién era y cómo estaba el negocio, que la caja instalada guarda para
 * abrir sin internet (ver `sesion-sin-internet`). Las ventas que esperan
 * internet NO: están en la base del computador y son plata que entró.
 */
const DE_LA_SESION = [DATOS_PARA_ENTRAR, CUENTA_DE_LA_CAJA_INSTALADA, EN_ESPERA_DE_LA_CAJA_INSTALADA, SESION_DE_LA_CAJA]

export function olvidarLoDeLaSesion(almacen: Pick<Storage, 'removeItem'> | null = guardado()): void {
  // La medición de uso deja de atribuirle lo que siga a quien se fue.
  olvidarPersona()
  // Lo que las pantallas guardan en memoria para volver al tiro (el stock de
  // Inventario) va separado por persona, pero en un equipo compartido no tiene
  // por qué sobrevivir a la sesión de quien lo trajo.
  olvidarTodo()
  if (almacen === null) return
  for (const clave of DE_LA_SESION) {
    try {
      almacen.removeItem(clave)
    } catch {
      // Sin almacenamiento no había nada guardado que olvidar.
    }
  }
}

function guardado(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}
