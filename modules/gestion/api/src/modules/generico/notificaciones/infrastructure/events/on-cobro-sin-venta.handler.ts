import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { mandarAvisoCritico } from './mandar-aviso-critico';

export interface CobroSinVentaEvent extends DomainEvent {
  intentoId: string;
  ventaId: string;
  monto: number;
  /** Por qué la venta no quedó hecha. Puede faltar en los avisos anteriores a que se guardara. */
  motivo?: string;
}

/**
 * Escucha `pago-pos.cobro-sin-venta` (pagos, M0-RF6): la máquina aprobó un
 * cobro y, pasado el plazo, la venta no quedó hecha. Es plata del cliente sin
 * boleta, y el dueño tiene que enterarse aunque no esté mirando la caja.
 *
 * El aviso es uno por cobro: la referencia es el intento, y la base no deja
 * entrar dos avisos iguales el mismo día (`crearSiNoExiste`). Es plata: lo ven
 * los administradores (por su tipo) y va también al correo del dueño.
 */
@Injectable()
export class OnCobroSinVentaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCobroSinVentaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly dueno?: DuenoDelNegocioPort,
    private readonly correo?: CorreoPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('pago-pos.cobro-sin-venta', (evento) => this.manejar(evento as CobroSinVentaEvent));
  }

  async manejar(evento: CobroSinVentaEvent): Promise<void> {
    const titulo = `Se cobraron $${evento.monto.toLocaleString('es-CL')} con tarjeta y la venta no quedó hecha`;
    const mensaje =
      `${evento.motivo ?? 'La máquina aprobó el pago, pero la venta sigue sin boleta.'} ` +
      'Revisa los cobros sin venta: hay que emitir la venta o devolver el pago.';
    const { creada } = await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'cobro_sin_venta',
      titulo,
      mensaje,
      datosContexto: { intentoId: evento.intentoId, ventaId: evento.ventaId },
      referenciaId: `cobro-sin-venta:${evento.intentoId}`,
    });
    if (creada) {
      await mandarAvisoCritico(this.logger, this.dueno, this.correo, {
        titulo,
        mensaje,
        ruta: '/caja',
        boton: 'Revisar la caja',
      });
    }
  }
}
