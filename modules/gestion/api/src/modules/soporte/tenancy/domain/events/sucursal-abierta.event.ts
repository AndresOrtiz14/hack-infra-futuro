import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Se abrió un local nuevo.
 *
 * Lo escucha inventario para abrirle su ficha de stock en 0 a cada producto del
 * catálogo. Sin esto, el local nuevo arrancaría sin fichas y el primer
 * movimiento de cualquier producto fallaría con "no existe stock" — el dueño
 * abriría el local y no podría cargarle mercadería.
 */
export class SucursalAbierta implements DomainEvent {
  readonly eventName = 'sucursal.abierta';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly nombre: string,
    readonly esCasaMatriz: boolean,
  ) {}
}
