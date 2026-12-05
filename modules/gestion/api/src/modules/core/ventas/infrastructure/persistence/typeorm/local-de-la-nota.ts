import { EntityManager } from 'typeorm';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { NotaDeOtroLocalException } from '../../../ventas.exceptions';
import { NotaCreditoOrmEntity } from './nota-credito.orm-entity';
import { NotaDebitoOrmEntity } from './nota-debito.orm-entity';

/**
 * El local de una nota de crédito o de débito: el que ya tenía si existe, o el
 * activo si es nueva. Mismo criterio que `localDeLaVenta` del comprobante.
 *
 * La nota es del local donde se hizo la devolución, y eso se decide UNA vez, al
 * crear el borrador. Después no cambia: ni al agregarle líneas desde otro
 * local, ni al emitirla, ni cuando el SII la acepta (eso lo guarda un proceso
 * que no está parado en ningún local, y antes la dejaba sin local).
 *
 * Crearla desde "Todos los locales" falla con `SIN_SUCURSAL_ACTIVA`: una
 * devolución no pasa en el negocio entero, pasa en un mostrador.
 */
export async function localDeLaNota(
  manager: EntityManager,
  entidad: typeof NotaCreditoOrmEntity | typeof NotaDebitoOrmEntity,
  tenantId: string,
  notaId: string,
  operacion: string,
): Promise<string> {
  const existente = await manager.findOne(entidad, {
    where: { id: notaId, tenantId },
    select: { id: true, sucursalId: true },
  });
  return existente?.sucursalId ?? SucursalContext.paraEscribir(operacion);
}

/**
 * Emitir exige estar parado en el local de la nota.
 *
 * Al emitir es cuando la mercadería vuelve al estante y la plata sale del
 * cajón, y esas reacciones corren en el local de la sesión. Emitir desde
 * "Todos los locales" fallaba al reponer el stock; emitir desde otro local lo
 * reponía en ese otro. Las dos cosas se cortan acá, antes de tomar número.
 */
export function exigirElLocalDeLaNota(localDeLaNota: string, operacion: string): void {
  if (SucursalContext.paraEscribir(operacion) !== localDeLaNota) {
    throw new NotaDeOtroLocalException();
  }
}
