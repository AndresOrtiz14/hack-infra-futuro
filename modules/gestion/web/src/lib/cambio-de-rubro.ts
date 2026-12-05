import { RUBROS, RUBROS_QUE_SE_OFRECEN } from '../api/config'

export interface OpcionDeRubro {
  codigo: string
  nombre: string
}

/**
 * LOS RUBROS A LOS QUE SE PUEDE CAMBIAR UN NEGOCIO YA CREADO.
 *
 * Los mismos que se ofrecen al registrarse, más el que ya tiene aunque ya no se
 * ofrezca: un negocio de un rubro que ya no se ofrece tiene que ver su rubro
 * elegido, no una lista que lo esconde.
 */
export function rubrosParaCambiar(actual: string): OpcionDeRubro[] {
  const opciones: OpcionDeRubro[] = RUBROS_QUE_SE_OFRECEN.map((r) => ({ codigo: r.codigo, nombre: r.nombre }))
  if (!opciones.some((r) => r.codigo === actual)) {
    const conocido = RUBROS.find((r) => r.codigo === actual)
    opciones.push({ codigo: actual, nombre: conocido?.nombre ?? actual })
  }
  return opciones
}

/** El nombre del rubro para mostrar, o el código si el sistema no lo conoce. */
export function nombreDelRubro(codigo: string): string {
  return RUBROS.find((r) => r.codigo === codigo)?.nombre ?? codigo
}

/**
 * LO QUE CAMBIA, dicho antes de apretar. Es lo que hace el servidor al cambiar
 * el rubro (`aplicarPresetRubro`): vuelve a poner las palabras, el color y los
 * módulos que trae el rubro nuevo, y apaga los que eran del anterior. Lo que
 * tiene el negocio adentro no se toca, y la emisión ante el SII tampoco.
 *
 * Devuelve null si no hay nada que cambiar (eligió el mismo).
 */
export function queCambiaAlCambiarDeRubro(actual: string, nuevo: string): string[] | null {
  if (actual === nuevo) return null
  return [
    `Tu negocio pasa de ${nombreDelRubro(actual).toLowerCase()} a ${nombreDelRubro(nuevo).toLowerCase()}.`,
    'Los nombres del menú (producto, cliente, venta) vuelven a los de ese rubro, y si los habías cambiado a mano se pierden.',
    'El color de la marca vuelve al del rubro. Lo puedes cambiar de nuevo en Apariencia.',
    'Los módulos quedan como los trae ese rubro para tu plan: se encienden los suyos y se apagan los del rubro anterior. Revisa la pestaña Módulos después.',
    'Tus productos, ventas, clientes, caja y documentos no se tocan, y si emites boletas o facturas eso sigue igual.',
  ]
}
