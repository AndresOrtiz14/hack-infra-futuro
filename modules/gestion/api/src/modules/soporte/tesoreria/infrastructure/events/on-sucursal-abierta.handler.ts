import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { SembrarCuentasPorDefectoUseCase } from '../../application/cuenta/sembrar-cuentas-por-defecto.use-case';

interface SucursalAbiertaDTO extends DomainEvent {
  nombre: string;
  esCasaMatriz: boolean;
}

/**
 * Un local nuevo nace con SU Caja de efectivo asignada al medio `efectivo`. El
 * resto de los medios los resuelve la configuración del negocio (banco y
 * billetera son del negocio, no del cajón). Mismo patrón que inventario, que
 * abre la ficha de stock de cada producto en el local nuevo.
 *
 * `tenant.creado` ya siembra la casa matriz; si este evento llega también para
 * ella, el sembrado es idempotente y no hace nada.
 */
@Injectable()
export class OnSucursalAbiertaSembrarCajaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnSucursalAbiertaSembrarCajaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly sembrar: SembrarCuentasPorDefectoUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('sucursal.abierta', (evento) => this.manejar(evento as SucursalAbiertaDTO));
  }

  private async manejar(evento: SucursalAbiertaDTO): Promise<void> {
    const { creado } = await SucursalContext.runEn(evento.aggregateId, () =>
      this.sembrar.execute({ esCasaMatriz: evento.esCasaMatriz }),
    );
    if (creado) {
      this.logger.log(`Caja sembrada para el local ${evento.nombre} (${evento.aggregateId})`);
    }
  }
}
