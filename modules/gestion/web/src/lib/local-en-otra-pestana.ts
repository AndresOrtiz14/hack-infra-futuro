import { K_SUCURSAL } from '../api/client'

/** Lo que trae el aviso del navegador cuando otra pestaña cambia lo guardado (`StorageEvent`). */
export interface CambioGuardado {
  key: string | null
  newValue: string | null
}

/**
 * ¿OTRA PESTAÑA SE CAMBIÓ DE LOCAL? (29-11-2026, #145 de la lista).
 *
 * El local elegido vive en el navegador y lo comparten todas las pestañas,
 * pero cada pestaña carga sus pantallas con el local que tenía al abrir. Con
 * dos pestañas abiertas, cambiar de local en una dejaba a la otra mostrando la
 * caja y el stock del local anterior, y mandando sus ventas al nuevo.
 *
 * El navegador le avisa a cada pestaña cuando otra cambia lo guardado (el
 * evento `storage`, que nunca llega a la pestaña que hizo el cambio). Esto
 * decide si ese aviso es un cambio de local que deja a esta pestaña atrasada:
 *
 * - tiene que ser la llave del local;
 * - con un local puesto: si se borró, es otra persona que entró o salió, y eso
 *   lo resuelve la sesión, no esto;
 * - y distinto del que esta pestaña cargó.
 */
export function otraPestanaCambioElLocal(cambio: CambioGuardado, elDeEstaPestana: string | null): boolean {
  if (cambio.key !== K_SUCURSAL) return false
  if (cambio.newValue === null) return false
  return cambio.newValue !== elDeEstaPestana
}
