import { SetMetadata } from '@nestjs/common';

export const PERMITIDO_CON_FOLIO_IMPRESO_KEY = 'permitidoConFolioImpreso';

/**
 * LA BOLETA QUE YA SALIÓ IMPRESA SUBE AUNQUE EL PLAN HAYA VENCIDO (28-11-2026).
 *
 * La caja instalada vende sin internet e imprime la boleta con un folio de los
 * que se apartó. Si mientras tanto el negocio pasó a modo consulta o lo
 * suspendieron, `PlanVigenteGuard` le respondía 402 a la subida y esa boleta,
 * que el cliente ya se llevó con su folio, nunca llegaba al SII.
 *
 * Con esta marca, la escritura pasa por el candado del plan SOLO si el cuerpo
 * trae el folio ya impreso y la caja que lo imprimió (`folio` y
 * `dispositivoId`). Lo demás de la ruta sigue cerrado: una venta sin folio
 * propio es un documento nuevo, y eso es lo que el modo consulta no deja
 * hacer. Que el folio sea de verdad de esa caja lo revisa la venta después.
 *
 * Solo la lleva `POST /ventas/de-la-caja`.
 */
export const PermitidoConFolioImpreso = () => SetMetadata(PERMITIDO_CON_FOLIO_IMPRESO_KEY, true);
