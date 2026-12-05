/**
 * Corre `fn` dentro del negocio (y del local, si lo hay) de un intento.
 *
 * Lo usan los procesos que no vienen de un pedido: el barrido y el aviso del
 * proveedor. El local importa: los eventos que salen de ahí lo llevan, y la
 * venta que se completa sola lo necesita para emitir en el local correcto. Lo
 * inyecta la infraestructura (TenantContext y SucursalContext).
 */
export type CorrerEnNegocio = <T>(tenantId: string, sucursalId: string | null, fn: () => Promise<T>) => Promise<T>;
