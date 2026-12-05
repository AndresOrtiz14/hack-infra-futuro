import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Se volvió a abrir un local que estaba cerrado.
 *
 * Lo escucha inventario para abrirle la ficha de stock en 0 a los productos
 * que se crearon mientras el local estuvo cerrado: el producto nuevo abre su
 * ficha solo en los locales abiertos, y sin esto el local reabierto vendía esos
 * productos sin descontarlos (24-10-2026).
 *
 * Es un evento aparte de `sucursal.abierta` a propósito: ese además siembra la
 * caja del local, y el local reabierto ya tiene la suya.
 */
export class SucursalReabierta implements DomainEvent {
  readonly eventName = 'sucursal.reabierta';
  readonly occurredOn = new Date();

  constructor(
    readonly aggregateId: string,
    readonly nombre: string,
  ) {}
}
