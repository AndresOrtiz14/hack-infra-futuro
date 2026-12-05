import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SembrarConsumidorFinalUseCase } from '../../application/sembrar-consumidor-final.use-case';

/**
 * Abre el "Consumidor Final" del tenant apenas se crea la empresa.
 *
 * POR QUÉ EXISTE: sin él, el negocio recién dado de alta **no puede vender**. El
 * POS le asigna toda venta de mostrador al Consumidor Final; si no existe, cae
 * al primer cliente de la lista, y como la lista está vacía queda sin cliente y
 * el cobro falla con "necesitas un cliente con RUT" aunque sea una boleta. Peor
 * todavía cuando cargan su primer cliente: **todas las boletas de mostrador se
 * le anotan a esa persona**, que ve su ficha llena de compras que no hizo.
 *
 * El caso de uso y el endpoint (`POST /clientes/consumidor-final`) ya existían;
 * lo que faltaba era que alguien los llamara solo. Es idempotente (RN-07: a lo
 * más uno por tenant), así que una reentrega del evento no duplica nada.
 *
 * Abre el scope del tenant con `TenantContext.run`, igual que
 * `OnTenantCreadoHandler` de identidad: el evento se despacha desde el alta, que
 * corre en el scope de quien está creando la empresa, no en el de la empresa
 * nueva.
 */
@Injectable()
export class OnTenantCreadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnTenantCreadoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly sembrar: SembrarConsumidorFinalUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('tenant.creado', (evento) => this.manejar(evento));
  }

  private async manejar(evento: DomainEvent): Promise<void> {
    await TenantContext.run(evento.aggregateId, async () => {
      const { creado } = await this.sembrar.execute();
      if (creado) {
        this.logger.log(`Consumidor Final abierto para el tenant ${evento.aggregateId}`);
      }
    });
  }
}
