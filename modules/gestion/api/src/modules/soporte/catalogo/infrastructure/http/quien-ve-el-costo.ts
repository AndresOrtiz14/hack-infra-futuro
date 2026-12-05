/**
 * EL CAJERO NO LEE EL COSTO POR LA API (re-auditoría del 19-10).
 *
 * `GET /productos` lo abren casi todas las pantallas que venden (el mostrador,
 * el salón, los pedidos), y devolvía el costo de cada producto. La pantalla del
 * cajero no lo muestra, pero con su token se bajaba la lista entera con lo que
 * el negocio paga por cada cosa: el margen del dueño en manos de cualquiera.
 *
 * Lo ven el administrador y quien tiene un módulo que trabaja con el costo:
 * Stock y Productos (con la merma y cambiar precios adentro), los reportes con
 * su tablero (el margen), la producción y las recetas (lo que cuesta hacer
 * algo) y las promociones (no regalar bajo el costo). Para los demás el costo viaja como
 * `null`, que la pantalla ya lee como "sin costo".
 */
export const MODULOS_QUE_VEN_EL_COSTO = [
  'inventario',
  'reportes',
  'produccion',
  'recetas',
  'promociones',
] as const;

export interface QuienPide {
  esAdmin?: boolean;
  modulos?: readonly string[];
}

export function puedeVerElCosto(usuario: QuienPide | undefined): boolean {
  // Sin usuario (un proceso interno) no se esconde nada: el guard ya decidió.
  if (usuario === undefined) return true;
  if (usuario.esAdmin === true) return true;
  return (usuario.modulos ?? []).some((m) => (MODULOS_QUE_VEN_EL_COSTO as readonly string[]).includes(m));
}

/** La lista sin el costo, para quien no lo puede ver. */
export function sinElCostoSiNoCorresponde<T extends { costo: number | null }>(
  productos: T[],
  usuario: QuienPide | undefined,
): T[] {
  return puedeVerElCosto(usuario) ? productos : productos.map((p) => ({ ...p, costo: null }));
}
