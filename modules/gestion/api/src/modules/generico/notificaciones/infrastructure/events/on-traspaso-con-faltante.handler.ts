import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';

/** Forma real publicada por inventario: ver `traspaso.events.ts`. */
interface TraspasoConFaltanteEvent extends DomainEvent {
  numero: number;
  origenNombre: string | null;
  destinoNombre: string | null;
  faltantes: Array<{ descripcion: string; cantidad: number }>;
  costo: number | null;
}

/** "3 Coca 1,5 L, 2 Pan" para el aviso; los primeros tres y cuántos más. */
export function textoDeLosFaltantes(faltantes: TraspasoConFaltanteEvent['faltantes']): string {
  const lista = faltantes.slice(0, 3).map((f) => `${f.cantidad.toLocaleString('es-CL')} ${f.descripcion}`);
  const mas = faltantes.length > 3 ? ` y ${faltantes.length - 3} más` : '';
  return `${lista.join(', ')}${mas}`;
}

/**
 * FALTÓ MERCADERÍA EN UN TRASPASO: aviso al administrador (decisión del
 * 18-10). Lo que no llegó ya quedó como merma del destino; el aviso es para
 * que alguien pregunte qué pasó en el camino, que es plata.
 *
 * Uno por traspaso: la referencia es el traspaso, y la doble entrega del bus
 * choca contra el índice único de la campana.
 */
@Injectable()
export class OnTraspasoConFaltanteHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('traspaso.con-faltante', (evento) => this.manejar(evento as TraspasoConFaltanteEvent));
  }

  async manejar(evento: TraspasoConFaltanteEvent): Promise<void> {
    const ruta =
      evento.origenNombre && evento.destinoNombre ? ` de ${evento.origenNombre} a ${evento.destinoNombre}` : '';
    const plata = evento.costo !== null && evento.costo > 0 ? ` Al costo son $${evento.costo.toLocaleString('es-CL')}.` : '';
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'traspaso_con_faltante',
      titulo: `Faltó mercadería en el traspaso N° ${evento.numero}`,
      mensaje:
        `Al recibir el traspaso${ruta} faltó: ${textoDeLosFaltantes(evento.faltantes ?? [])}.${plata} ` +
        'Quedó anotado como merma del local que lo recibió. Lo ves en Stock, Traspasos.',
      datosContexto: { traspasoId: evento.aggregateId, numero: evento.numero },
      referenciaId: `traspaso-faltante:${evento.aggregateId}`,
    });
  }
}
