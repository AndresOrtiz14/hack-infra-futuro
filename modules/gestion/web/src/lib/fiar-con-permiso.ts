import type { Me } from '../api/types'
import { puedeVer } from './permisos'

/**
 * FIAR ES PRESTAR LA PLATA DEL DUEÑO, ASÍ QUE LO DECIDE EL DUEÑO.
 *
 * El fiado tiene su propio módulo en el catálogo (`cuenta_corriente`, la
 * pantalla Fiado). Pero el mostrador ofrecía el botón "Fiado" a cualquiera que
 * pudiera vender, así que el cajero sin ese permiso fiaba igual: la venta salía
 * a crédito y la deuda quedaba anotada en la cuenta del cliente. Y como la
 * lista de deudores SÍ pide el permiso, la advertencia de al lado ("ya te debe
 * $84.000") le llegaba vacía. O sea: fiaba a ciegas, que es exactamente lo que
 * no tiene que pasar.
 *
 * Con esto el botón aparece solo cuando la persona puede ver la deuda que está
 * por agrandar. Al que no lo tiene no se le esconde una función que necesita:
 * se le saca una decisión que no es suya.
 *
 * Y sirve para la otra mitad del problema: si el negocio apagó Fiado en
 * Configuración, el botón tampoco tiene por qué seguir ahí (`puedeVer` filtra
 * primero por los módulos del negocio, antes que por los de la persona).
 */
export function puedeFiar(user: Me | null, modulosDelNegocio?: string[]): boolean {
  return puedeVer(user, 'cuenta_corriente', modulosDelNegocio)
}

/**
 * Los medios que esta persona puede elegir en el mostrador.
 *
 * Recibe la lista y devuelve la lista, sin conocerla: los medios de pago los
 * arma el POS (y el cobro integrado los va a armar distinto cuando el equipo
 * tenga máquina). Acá solo se saca el que no corresponde.
 */
export function mediosQuePuedeUsar<T extends { id: string }>(medios: readonly T[], fiaAlguien: boolean): T[] {
  return medios.filter((m) => m.id !== 'fiado' || fiaAlguien)
}

/**
 * El medio que queda elegido cuando "Fiado" no está disponible.
 *
 * Sin esto, un cajero sin el permiso podía quedar con `fiado` elegido (viene
 * guardado del intento anterior, o del medio por defecto) sin ningún botón
 * prendido en pantalla, y el cobro salía a crédito sin que nadie lo hubiera
 * pedido: el peor de los dos mundos.
 */
export function medioSinFiado<T extends string>(actual: T, fiaAlguien: boolean, porDefecto: T): T {
  return actual === 'fiado' && !fiaAlguien ? porDefecto : actual
}

/**
 * EL ANCHO DE LA FILA DE MEDIOS, SEGÚN CUÁNTOS BOTONES QUEDARON.
 *
 * Eran cinco fijos, así que la clase estaba escrita a mano. Ahora la fila
 * cambia por dos motivos a la vez: el que no puede fiar pierde un botón, y el
 * equipo con máquina integrada junta débito y crédito en "Tarjeta" y pierde
 * otro. Las dos cosas juntas dejan tres, un número que ninguna de las dos
 * cuentas por separado contempla, y los botones salían estirados o cortados.
 *
 * DEVUELVE LITERALES COMPLETOS: Tailwind lee el código fuente, y una clase
 * armada con `+` en tiempo de ejecución no entra al CSS del build. Anda en
 * desarrollo y se rompe en producción, que es el peor orden posible.
 */
export function grillaDeMedios(cuantos: number): string {
  if (cuantos >= 5) return 'grid-cols-5'
  if (cuantos === 4) return 'grid-cols-4'
  if (cuantos === 3) return 'grid-cols-3'
  return 'grid-cols-2'
}
